"use strict";

const prazosDasOps = (() => {
  const situacoes = {
    prazo: "Produzida no prazo",
    produzidaAtraso: "Produzida com atraso",
    emAtraso: "Em atraso",
    riscoAtraso: "Risco de atraso",
    emAberto: "Em aberto",
    semPrazo: "Sem prazo",
    semData: "Produzida sem data"
  };
  const numero = new Intl.NumberFormat("pt-BR");
  const minuto = segundos => Math.floor(segundos / 60);

  function lerPrazos(dados) {
    return new Map(Object.entries(dados ?? {}).filter(([, valor]) => Number.isFinite(valor)));
  }

  function agrupar(filas, formatarOP, dadosConclusoes, programar, dadosInicios) {
    const conclusoes = new Map(Object.entries(dadosConclusoes ?? {}));
    const inicios = new Map(Object.entries(dadosInicios ?? {}));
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
          inicio: Infinity, fim: -Infinity, inicioApontado: Infinity,
          temFim: true, fimPendente: -Infinity, temFimPendente: true,
          produzida: true, temData: true, conclusao: -Infinity
        };
        grupo.quantidade += Number(item.qtd) || 0;
        const produto = [item.codigo, item.descricao]
          .map(valor => String(valor ?? "").trim())
          .filter(Boolean)
          .join(" — ");
        if (produto) grupo.produtos.add(produto);

        const {inicio, fim} = agenda[indice] ?? {};
        if (Number.isFinite(inicio)) grupo.inicio = Math.min(grupo.inicio, inicio);
        if (Number.isFinite(fim)) grupo.fim = Math.max(grupo.fim, fim);
        else grupo.temFim = false;

        const inicioApontado = inicios.get(item.idProducao);
        if (Number.isFinite(inicioApontado)) grupo.inicioApontado = Math.min(grupo.inicioApontado, inicioApontado);
        const data = conclusoes.get(item.idProducao);
        if (!conclusoes.has(item.idProducao)) {
          grupo.produzida = false;
          if (Number.isFinite(fim)) grupo.fimPendente = Math.max(grupo.fimPendente, fim);
          else grupo.temFimPendente = false;
        }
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
    if (!grupo.produzida) {
      if (minuto(agora) > minuto(prazo)) return "emAtraso";
      if (grupo.temFimPendente && minuto(grupo.fimPendente) > minuto(prazo)) return "riscoAtraso";
      return "emAberto";
    }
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
      <dialog class="alterar-prazo-otif" aria-labelledby="titulo-alterar-prazo">
        <form>
          <h2 id="titulo-alterar-prazo">Alterar prazo</h2>
          <label>Novo prazo <input name="prazo" type="datetime-local" required></label>
          <div class="acoes">
            <button type="button" class="usar-fim-otif">Usar fim atualizado do mapa</button>
            <button type="submit" class="primario">Salvar prazo</button>
            <button type="button" class="cancelar-prazo-otif">Cancelar</button>
          </div>
        </form>
      </dialog>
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
    const dialogo = painel.querySelector(".alterar-prazo-otif");
    const formPrazo = dialogo.querySelector("form");
    const campoPrazo = formPrazo.elements.prazo;
    const usarFim = dialogo.querySelector(".usar-fim-otif");
    dialogo.querySelector(".cancelar-prazo-otif").onclick = () => dialogo.close();

    function valorDoCampo(segundos) {
      return Number.isFinite(segundos) ? new Date(segundos * 1000).toISOString().slice(0, 16) : "";
    }

    function editarPrazo(grupo, prazo, aplicar) {
      dialogo.querySelector("h2").textContent = "Alterar prazo da " + grupo.op;
      campoPrazo.setCustomValidity("");
      campoPrazo.value = valorDoCampo(prazo);
      usarFim.disabled = !grupo.temFim;
      usarFim.onclick = () => {
        campoPrazo.setCustomValidity("");
        campoPrazo.value = valorDoCampo(grupo.fim);
      };
      campoPrazo.oninput = () => campoPrazo.setCustomValidity("");
      formPrazo.onsubmit = evento => {
        evento.preventDefault();
        const segundos = Date.parse(campoPrazo.value + "Z") / 1000;
        if (!Number.isFinite(segundos) || valorDoCampo(segundos) !== campoPrazo.value) {
          campoPrazo.setCustomValidity("Informe uma data e um horário válidos.");
          campoPrazo.reportValidity();
          return;
        }
        aplicar(segundos);
        dialogo.close();
      };
      dialogo.showModal();
    }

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
      if (dialogo.open) dialogo.close();
      lista.replaceChildren();
      seletor.onchange = preencher.onclick = null;
      preencher.disabled = true;
      filtro.hidden = vazio.hidden = true;
      opSemNumero.textContent = "";
      resumo.textContent = mensagem;
    }

    function apresentar({ops, semOp}, prazos, agora) {
      limpar();
      const instanteLeitura = performance.now();
      filtro.hidden = !ops.length;
      opSemNumero.textContent = semOp ? `${numero.format(semOp)} linha(s) sem número de OP.` : "";
      const linhas = ops.map(grupo => {
        const linha = elemento(lista, "li", "");
        const ordem = elemento(linha, "div", "");
        elemento(ordem, "strong", grupo.op);
        for (const produto of grupo.produtos) elemento(ordem, "div", produto);
        elemento(ordem, "small", numero.format(grupo.quantidade) + " peças programadas");
        const inicio = elemento(linha, "div", "");
        elemento(inicio, "small", "Início planejado");
        elemento(inicio, "div", mostrarData(grupo.inicio) || "—");
        elemento(inicio, "small", "Início apontado");
        elemento(inicio, "div", mostrarData(grupo.inicioApontado) || "—");
        const fim = elemento(linha, "div", "");
        elemento(fim, "small", "Fim planejado");
        elemento(fim, "div", grupo.temFim ? mostrarData(grupo.fim) || "—" : "—");
        elemento(fim, "small", "Fim apontado");
        elemento(fim, "div", grupo.produzida && grupo.temData ? mostrarData(grupo.conclusao) : "—");
        const prazo = elemento(linha, "div", "");
        elemento(prazo, "small", "Prazo da OP");
        const prazoTexto = elemento(prazo, "div", "");
        if (salvarPrazo && !grupo.produzida) {
          const alterar = elemento(prazo, "button", "Alterar prazo");
          alterar.type = "button";
          alterar.setAttribute("aria-label", "Alterar prazo da " + grupo.op);
          alterar.onclick = () => editarPrazo(grupo, prazos.get(grupo.op), novoPrazo => {
            prazos.set(grupo.op, novoPrazo);
            salvarPrazo();
            atualizar();
          });
        }
        const resultado = elemento(linha, "strong", "");
        resultado.className = "situacao-otif";
        return {grupo, linha, resultado, prazoTexto};
      });

      const itensComFim = salvarPrazo ? ops.filter(grupo => grupo.temFim) : [];

      function atualizar() {
        const agoraAtualizado = agora + (performance.now() - instanteLeitura) / 1000;
        const totais = Object.fromEntries(Object.keys(situacoes).map(situacao => [situacao, 0]));
        let visiveis = 0;
        for (const {grupo, linha, resultado, prazoTexto} of linhas) {
          const prazo = prazos.get(grupo.op);
          const situacao = estado(grupo, prazo, agoraAtualizado);
          prazoTexto.textContent = mostrarData(prazo) || "—";
          totais[situacao]++;
          resultado.textContent = situacoes[situacao];
          resultado.dataset.situacao = situacao;
          linha.hidden = Boolean(seletor.value && seletor.value !== situacao);
          if (!linha.hidden) visiveis++;
        }
        resumo.textContent = ops.length
          ? `Produzidas no prazo ${totais.prazo} · Produzidas com atraso ${totais.produzidaAtraso} · Em atraso ${totais.emAtraso} · Risco de atraso ${totais.riscoAtraso}`
          : "";
        preencher.disabled = !itensComFim.some(grupo => !prazos.has(grupo.op));
        vazio.hidden = visiveis > 0;
        vazio.textContent = ops.length ? "Nenhuma OP nesta situação." : "Nenhuma OP na programação desta área.";
      }

      if (salvarPrazo) {
        preencher.onclick = () => {
          for (const grupo of itensComFim) {
            if (!prazos.has(grupo.op)) prazos.set(grupo.op, grupo.fim);
          }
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
