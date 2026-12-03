"use strict";

const previsaoOtif = (() => {
  const situacoes = {
    prazo: "No prazo",
    atraso: "Atraso previsto",
    semPrazo: "Sem prazo",
    semPrevisao: "Sem previsão"
  };
  const numero = new Intl.NumberFormat("pt-BR");
  const percentual = new Intl.NumberFormat("pt-BR", {style: "percent", maximumFractionDigits: 1});

  function lerPrazos(dados) {
    return new Map(Object.entries(dados ?? {}).filter(([, valor]) => Number.isFinite(valor)));
  }

  function agrupar(filas, programar, formatarOP) {
    const ops = new Map();
    let semOp = 0;
    for (const fila of filas) {
      const agenda = programar(fila);
      fila.itens.forEach((item, indice) => {
        const op = formatarOP(item.op);
        if (!op) {
          semOp++;
          return;
        }
        const grupo = ops.get(op) ?? {op, quantidade: 0, inicio: Infinity, fim: -Infinity, previsaoCompleta: true};
        const {inicio, fim} = agenda[indice] ?? {};
        grupo.quantidade += Number(item.qtd) || 0;
        if (Number.isFinite(inicio) && Number.isFinite(fim)) {
          grupo.inicio = Math.min(grupo.inicio, inicio);
          grupo.fim = Math.max(grupo.fim, fim);
        } else {
          grupo.previsaoCompleta = false;
        }
        ops.set(op, grupo);
      });
    }
    return {
      ops: [...ops.values()].sort((a, b) => a.op.localeCompare(b.op, "pt-BR", {numeric: true})),
      semOp
    };
  }

  function iniciar(painel, area, mostrarData, salvarPrazo) {
    painel.innerHTML = `
      <h2 id="titulo-otif">OTIF</h2>
      <nav class="abas-area" aria-label="Áreas do OTIF">
        <a href="?area=injetoras&visao=otif">Injetoras</a>
        <a href="?area=sopro&visao=otif">Sopro</a>
      </nav>
      <p>Previsão de conclusão das ordens de produção em relação ao prazo.</p>
      <div class="acoes prazos-otif" hidden>
        <button type="button" class="primario">Usar fim do mapa como prazo</button>
        <small>Preenche os prazos das OPs que ainda não têm um prazo de referência.</small>
      </div>
      <label class="filtro-otif" hidden>Situação
        <select>
          <option value="">Todas</option>
          <option value="prazo">No prazo</option>
          <option value="atraso">Atraso previsto</option>
          <option value="semPrazo">Sem prazo</option>
          <option value="semPrevisao">Sem previsão</option>
        </select>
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

    function estado(grupo, prazo) {
      if (!Number.isFinite(prazo)) return "semPrazo";
      if (!grupo.previsaoCompleta) return "semPrevisao";
      return Math.floor(grupo.fim / 60) <= Math.floor(prazo / 60) ? "prazo" : "atraso";
    }

    function limpar(mensagem = "") {
      lista.replaceChildren();
      seletor.onchange = preencher.onclick = null;
      preencher.disabled = true;
      filtro.hidden = vazio.hidden = true;
      opSemNumero.textContent = "";
      resumo.textContent = mensagem;
    }

    function apresentar({ops, semOp}, prazos) {
      limpar();
      filtro.hidden = !ops.length;
      opSemNumero.textContent = semOp ? `${numero.format(semOp)} linha(s) sem número de OP.` : "";
      const linhas = ops.map(grupo => {
        const linha = elemento(lista, "li", "");
        const ordem = elemento(linha, "div", "");
        elemento(ordem, "strong", grupo.op);
        elemento(ordem, "small", numero.format(grupo.quantidade) + " peças");
        const inicio = elemento(linha, "div", "");
        elemento(inicio, "small", "Início previsto");
        elemento(inicio, "span", grupo.previsaoCompleta ? mostrarData(grupo.inicio) : "—");
        const fim = elemento(linha, "div", "");
        elemento(fim, "small", "Fim previsto");
        elemento(fim, "span", grupo.previsaoCompleta ? mostrarData(grupo.fim) : "—");
        const prazo = elemento(linha, "div", "");
        elemento(prazo, "small", "Prazo do mapa");
        const prazoTexto = elemento(prazo, "span", "");
        const resultado = elemento(linha, "strong", "");
        resultado.className = "situacao-otif";
        return {grupo, linha, resultado, prazoTexto};
      });

      function atualizar() {
        const totais = {prazo: 0, atraso: 0, semPrazo: 0, semPrevisao: 0};
        let visiveis = 0;
        for (const {grupo, linha, resultado, prazoTexto} of linhas) {
          const prazo = prazos.get(grupo.op);
          const situacao = estado(grupo, prazo);
          prazoTexto.textContent = mostrarData(prazo) || "—";
          totais[situacao]++;
          resultado.textContent = situacoes[situacao];
          resultado.dataset.situacao = situacao;
          linha.hidden = Boolean(seletor.value && seletor.value !== situacao);
          if (!linha.hidden) visiveis++;
        }
        const comparaveis = totais.prazo + totais.atraso;
        resumo.textContent = comparaveis
          ? `${percentual.format(totais.prazo / comparaveis)} das OPs com prazo e previsão estão no prazo (${totais.prazo} de ${comparaveis}).`
          : "Nenhuma OP com prazo e previsão para comparar.";
        vazio.hidden = visiveis > 0;
        vazio.textContent = ops.length ? "Nenhuma OP nesta situação." : "Nenhuma OP programada nesta área.";
      }

      if (salvarPrazo) {
        const semPrazo = ops.filter(grupo => grupo.previsaoCompleta && !prazos.has(grupo.op));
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

    return {apresentar, limpar};
  }

  return {lerPrazos, agrupar, iniciar};
})();
