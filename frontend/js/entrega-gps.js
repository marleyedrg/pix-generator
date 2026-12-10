// Controle de GPS opcional da página "Registrar entrega".
(function (global) {
  const PRECISAO_BOA = 20;
  const PRECISAO_ACEITAVEL = 50;
  const LEITURA_VELHA_MS = 3 * 60 * 1000;

  function qualidadeGps(precisao) {
    if (precisao <= PRECISAO_BOA) return "boa";
    if (precisao <= PRECISAO_ACEITAVEL) return "media";
    return "fraca";
  }

  function criarGps({ incluirEl, caixaEl, statusEl, dicaEl, linkEl, btnAtualizarEl, aoMudar }) {
    const { coordenadas, linkMaps } = global.EntregaFormatacao;
    let melhorPosicao = null;
    let watchId = null;

    function mostrar() {
      if (!melhorPosicao) {
        linkEl.hidden = true;
        dicaEl.hidden = true;
        caixaEl.dataset.qualidade = "buscando";
        return;
      }

      const qualidade = qualidadeGps(melhorPosicao.precisao);
      const rotulos = { boa: "boa", media: "razoável", fraca: "fraca" };

      caixaEl.dataset.qualidade = qualidade;
      statusEl.textContent = `${coordenadas(melhorPosicao)} · ±${melhorPosicao.precisao} m (precisão ${rotulos[qualidade]})`;
      statusEl.classList.remove("aviso--erro");
      linkEl.href = linkMaps(melhorPosicao);
      linkEl.textContent = "Ver no Google Maps";
      linkEl.hidden = false;

      if (qualidade === "boa") {
        dicaEl.hidden = true;
      } else {
        dicaEl.textContent =
          qualidade === "fraca"
            ? 'Ainda impreciso: o celular deve estar usando Wi-Fi ou antena, não o GPS. Fique num lugar aberto por alguns segundos e confira se a "Precisão da localização do Google" está ligada nas configurações de localização do Android.'
            : "Melhorando… espere alguns segundos em lugar aberto.";
        dicaEl.hidden = false;
      }
    }

    function aoReceberPosicao(posicao) {
      const nova = {
        lat: posicao.coords.latitude,
        lng: posicao.coords.longitude,
        precisao: Math.round(posicao.coords.accuracy),
        em: posicao.timestamp,
      };

      const guardadaVelha =
        melhorPosicao &&
        nova.em - melhorPosicao.em > LEITURA_VELHA_MS &&
        nova.precisao <= PRECISAO_ACEITAVEL;

      if (!melhorPosicao || nova.precisao <= melhorPosicao.precisao || guardadaVelha) {
        melhorPosicao = nova;
        mostrar();
        if (aoMudar) {
          aoMudar({ ativo: incluirEl.checked, posicao: melhorPosicao });
        }
      }
    }

    function aoErroGps(erro) {
      if (melhorPosicao) {
        return;
      }

      const mensagens = {
        1: "Permissão de localização negada. Libere no cadeado da barra de endereço e toque em Atualizar.",
        3: "O GPS está demorando. Toque em Atualizar.",
      };

      statusEl.textContent =
        mensagens[erro.code] || "Não consegui obter a localização. Toque em Atualizar.";
      statusEl.classList.add("aviso--erro");
    }

    function parar() {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    }

    function iniciar() {
      if (!("geolocation" in navigator)) {
        statusEl.textContent = "Este navegador não tem GPS.";
        statusEl.classList.add("aviso--erro");
        return;
      }

      parar();
      melhorPosicao = null;
      mostrar();
      statusEl.textContent = "Buscando localização…";
      statusEl.classList.remove("aviso--erro");

      watchId = navigator.geolocation.watchPosition(aoReceberPosicao, aoErroGps, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 60000,
      });
    }

    function resetar() {
      incluirEl.checked = false;
      caixaEl.hidden = true;
      parar();
      melhorPosicao = null;
      mostrar();
    }

    btnAtualizarEl.addEventListener("click", iniciar);

    incluirEl.addEventListener("change", () => {
      const ativo = incluirEl.checked;
      caixaEl.hidden = !ativo;

      if (ativo) {
        iniciar();
      } else {
        parar();
        melhorPosicao = null;
        mostrar();
      }

      if (aoMudar) {
        aoMudar({ ativo, posicao: ativo ? melhorPosicao : null });
      }
    });

    return {
      iniciar,
      parar,
      resetar,
      ativo: () => incluirEl.checked,
      obterPosicao: () => (incluirEl.checked ? melhorPosicao : null),
    };
  }

  global.EntregaGps = { criarGps };
})(window);
