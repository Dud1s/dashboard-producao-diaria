"use strict";

const prazosDasOps = (() => {
  const situacoes = {
    prazo: "Produzida no prazo",
    produzidaAtraso: "Produzida com atraso",
    emAtraso: "Em atraso",
    emAberto: "Em aberto",
    semPrazo: "Sem prazo",
    semData: "Produzida sem data"
  };
  const numero = new Intl.NumberFormat("pt-BR");
  const minuto = segundos => Math.floor(segundos / 60);

  function lerPrazos(dados) {
    return new Map(Object.entries(dados ?? {}).filter(([, valor]) => Number.isFinite(valor)));
  }

  function agrupar(filas, formatarOP, dadosConclusoes, programar) {
    const conclusoes = new Map(Object.entries(dadosConclusoes ?? {}));
    const ops = new Map();
    let semOp = 0;
    for (const fila of filas) {
      const agenda = programar?.(fila) ?? [];
      fila.itens.forEach((item, indice) => {
        const op = formatarOP(item.op);
        if (!op) {
          semOp++;
          return;
        }
        const grupo = ops.get(op) ?? {
          op, quantidade: 0, produtos: new Set(),
          fim: -Infinity, temFim: true, produzida: true, temData: true, conclusao: -Infinity
        };
        grupo.quantidade += Number(item.qtd) || 0;
        const produto = [item.codigo, item.descricao]
          .map(valor => String(valor ?? "").trim())
          .filter(Boolean)
          .join(" — ");
        if (produto) grupo.produtos.add(produto);

        const fim = agenda[indice]?.fim;
        if (Number.isFinite(fim)) grupo.fim = Math.max(grupo.fim, fim);
        else grupo.temFim = false;

        const data = conclusoes.get(item.idProducao);
        if (!conclusoes.has(item.idProducao)) grupo.produzida = false;
        if (Number.isFinite(data)) grupo.conclusao = Math.max(grupo.conclusao, data);
        else grupo.temData = false;

        ops.set(op, grupo);
      });
    }
    return {
      ops: [...ops.values()].sort((a, b) => a.op.localeCompare(b.op, "pt-BR", {numeric: true})),
      semOp
    };
  }

  function estado(grupo, prazo, agora) {
    if (!Number.isFinite(prazo)) return "semPrazo";
    if (!grupo.produzida) return minuto(agora) > minuto(prazo) ? "emAtraso" : "emAberto";
    if (!grupo.temData) return "semData";
    return minuto(grupo.conclusao) <= minuto(prazo) ? "prazo" : "produzidaAtraso";
  }

  function iniciar(painel, area, mostrarData, salvarPrazo) {
    painel.innerHTML = `
      <h2 id="titulo-otif">Cumprimento de prazos</h2>
      <nav class="abas-area" aria-label="Áreas de acompanhamento dos prazos">
        <a href="?area=injetoras&visao=otif">Injetoras</a>
        <a href="?area=sopro&visao=otif">Sopro</a>
      </nav>
      <div class="acoes">
        <button type="button" class="atualizar-prazos">Atualizar apontamentos</button>
      </div>
      <div class="acoes prazos-otif" hidden>
        <button type="button" class="primario">Usar fim do mapa como prazo</button>
        <small>Grava o prazo das OPs que ainda não têm um.</small>
      </div>
      <label class="filtro-otif" hidden>Situação
        <select><option value="">Todas</option></select>
      </label>
      <p class="resumo-otif" role="status"></p>
      <p class="op-sem-numero"></p>
      <ul class="lista-otif" role="list"></ul>
      <p class="vazio-otif" hidden></p>
    `;
    painel.querySelector(`a[href="?area=${area}&visao=otif"]`).setAttribute("aria-current", "page");
    const acoes = painel.querySelector(".prazos-otif");
    const preencher = acoes.querySelector("button");
    acoes.hidden = !salvarPrazo;
    const botaoAtualizar = painel.querySelector(".atualizar-prazos");
    const lista = painel.querySelector(".lista-otif");
    const filtro = painel.querySelector(".filtro-otif");
    const seletor = filtro.querySelector("select");
    const resumo = painel.querySelector(".resumo-otif");
    const opSemNumero = painel.querySelector(".op-sem-numero");
    const vazio = painel.querySelector(".vazio-otif");

    function elemento(pai, tag, texto) {
      const item = document.createElement(tag);
      item.textContent = texto;
      pai.append(item);
      return item;
    }

    for (const [valor, rotulo] of Object.entries(situacoes)) {
      elemento(seletor, "option", rotulo).value = valor;
    }

    function limpar(mensagem = "") {
      lista.replaceChildren();
      seletor.onchange = preencher.onclick = null;
      preencher.disabled = true;
      filtro.hidden = vazio.hidden = true;
      opSemNumero.textContent = "";
      resumo.textContent = mensagem;
    }

    function apresentar({ops, semOp}, prazos, agora) {
      limpar();
      filtro.hidden = !ops.length;
      opSemNumero.textContent = semOp ? `${numero.format(semOp)} linha(s) sem número de OP.` : "";
      const linhas = ops.map(grupo => {
        const linha = elemento(lista, "li", "");
        const ordem = elemento(linha, "div", "");
        elemento(ordem, "strong", grupo.op);
        for (const produto of grupo.produtos) elemento(ordem, "div", produto);
        elemento(ordem, "small", numero.format(grupo.quantidade) + " peças programadas");
        const prazo = elemento(linha, "div", "");
        elemento(prazo, "small", "Prazo do mapa");
        const prazoTexto = elemento(prazo, "span", "");
        const conclusao = elemento(linha, "div", "");
        elemento(conclusao, "small", "Conclusão apontada");
        elemento(conclusao, "span", grupo.produzida && grupo.temData ? mostrarData(grupo.conclusao) : "—");
        const resultado = elemento(linha, "strong", "");
        resultado.className = "situacao-otif";
        return {grupo, linha, resultado, prazoTexto};
      });

      function atualizar() {
        const totais = {prazo: 0, produzidaAtraso: 0, emAtraso: 0, emAberto: 0, semPrazo: 0, semData: 0};
        let visiveis = 0;
        for (const {grupo, linha, resultado, prazoTexto} of linhas) {
          const prazo = prazos.get(grupo.op);
          const situacao = estado(grupo, prazo, agora);
          prazoTexto.textContent = mostrarData(prazo) || "—";
          totais[situacao]++;
          resultado.textContent = situacoes[situacao];
          resultado.dataset.situacao = situacao;
          linha.hidden = Boolean(seletor.value && seletor.value !== situacao);
          if (!linha.hidden) visiveis++;
        }
        resumo.textContent = ops.length
          ? `Produzidas no prazo ${totais.prazo} · Produzidas com atraso ${totais.produzidaAtraso} · Em atraso ${totais.emAtraso}`
          : "";
        vazio.hidden = visiveis > 0;
        vazio.textContent = ops.length ? "Nenhuma OP nesta situação." : "Nenhuma OP na programação desta área.";
      }

      if (salvarPrazo) {
        const semPrazo = ops.filter(grupo => grupo.temFim && !prazos.has(grupo.op));
        preencher.disabled = !semPrazo.length;
        preencher.onclick = () => {
          for (const grupo of semPrazo) prazos.set(grupo.op, grupo.fim);
          preencher.disabled = true;
          salvarPrazo();
          atualizar();
        };
      }
      seletor.onchange = atualizar;
      atualizar();
    }

    return {apresentar, limpar, botaoAtualizar};
  }

  return {lerPrazos, agrupar, iniciar};
})();
