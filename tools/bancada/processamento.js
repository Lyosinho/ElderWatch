/* Análise do pulso no navegador, a mesma do monitor.py, para quando a página vem do próprio relógio (sem PC).
 *
 * Recebe as linhas cruas da placa (p,vermelho,ir · a,ms,x,y,z · t,°C · b,0|1 · s,1) e devolve, a cada lote,
 * o mesmo resumo que o monitor.py manda em /dados. Os comentários sobre o porquê de cada escolha estão no
 * monitor.py; aqui fica só a tradução. Mudou um, mude o outro (diagnostico/comparar_js.py confere os dois).
 */
(function (exportar) {
  "use strict";

  const FS = 105;
  const LIMIAR_DEDO = 30000;
  const ACOMODAR = Math.trunc(1.5 * FS);
  const SEM_BATIDA = Math.trunc(2.5 * FS);
  const ESQUECER_INTERVALOS = 6 * FS;
  const SEGURAR_BPM = 30 * FS;
  const A_BASE = 1 - Math.exp((-2 * Math.PI * 0.6) / FS);
  const A_SUAVE = 1 - Math.exp((-2 * Math.PI * 4.0) / FS);
  const JANELA_SUBIDA = Math.trunc(0.12 * FS);
  const REFRATARIO_MIN = Math.trunc(0.2 * FS);
  const RECALIBRAR = 2 * FS;
  const IBI_MIN = 0.33, IBI_MAX = 1.5;
  const JANELA_RITMO = 64, MINIMO_RITMO = 32;
  const ANTES_DO_PICO = Math.trunc(0.3 * FS), DEPOIS_DO_PICO = Math.trunc(0.6 * FS);
  const MARGEM_VIZINHA = Math.trunc(0.15 * FS);
  const TRECHO_MINIMO = Math.trunc(0.35 * FS);
  const ATRASO_DETECCAO = Math.trunc(0.25 * FS);
  const QUALIDADE_BOA = 0.75, QUALIDADE_RUIM = 0.6;
  const LADO_ASSIMETRIA = Math.trunc(0.15 * FS), ASSIMETRIA_MINIMA = 0.3;
  const LIMIAR_MOVIMENTO = 0.05;
  const LIMIAR_PPG = 0.015, SOSSEGO_MS = 3000;

  // deque(maxlen=...) do Python
  function empurrar(lista, valor, maximo) {
    lista.push(valor);
    if (lista.length > maximo) lista.shift();
  }

  const media = (valores) => valores.reduce((a, b) => a + b, 0) / valores.length;

  function mediana(valores) {
    const ordenados = [...valores].sort((a, b) => a - b);
    const meio = ordenados.length >> 1;
    return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
  }

  function desvio(valores) {
    const m = media(valores);
    return Math.sqrt(media(valores.map((v) => (v - m) ** 2)));
  }

  // round() do Python: empate vai para o par
  function arredondar(valor, casas = 0) {
    const fator = 10 ** casas, escalado = valor * fator;
    const empate = Math.abs(escalado - Math.trunc(escalado)) === 0.5;
    return (empate ? 2 * Math.round(escalado / 2) : Math.round(escalado)) / fator;
  }

  const agora = () => performance.now() / 1000;

  class PassaFaixa {
    constructor(inicial) {
      this.base = this.suave = inicial;
    }

    filtrar(valor) {
      this.base += A_BASE * (valor - this.base);
      this.suave += A_SUAVE * (valor - this.suave);
      return this.base - this.suave;
    }
  }

  class Pulso {
    constructor() {
      this.n = 0;
      this.zerar();
    }

    zerar() {
      this.dedoDesde = null;
      this.filtro = null;
      this.amp = this.ondaAnterior = 0;
      this.subidas = [];
      this.somaSubidas = 0;
      this.somasRecentes = [];
      this.somasBatidas = [];
      this.calibradoN = 0;
      this.subindo = false;
      this.picoSoma = this.picoValor = 0;
      this.picoN = 0;
      this.ultimaN = null;
      this.ibis = [];
      this.rejeitadas = 0;
    }

    get estado() {
      if (this.dedoDesde === null) return "sem-dedo";
      if (this.n - this.dedoDesde < ACOMODAR) return "acomodando";
      const referencia = this.ultimaN !== null ? this.ultimaN : this.dedoDesde + ACOMODAR;
      return this.n - referencia > SEM_BATIDA ? "instavel" : "medindo";
    }

    amostra(ir) {
      this.n += 1;
      if (ir < LIMIAR_DEDO) {
        if (this.dedoDesde !== null) this.zerar();
        return [0, null];
      }
      if (this.dedoDesde === null) {
        this.dedoDesde = this.n;
        this.filtro = new PassaFaixa(ir);
      }
      const onda = this.filtro.filtrar(ir);
      if (this.subidas.length === JANELA_SUBIDA) this.somaSubidas -= this.subidas[0];
      const subida = Math.max(onda - this.ondaAnterior, 0);
      empurrar(this.subidas, subida, JANELA_SUBIDA);
      this.somaSubidas += subida;
      empurrar(this.somasRecentes, this.somaSubidas, FS);
      this.ondaAnterior = onda;
      const desde = this.n - this.dedoDesde;
      if (desde < ACOMODAR) return [onda, null];
      if (desde === ACOMODAR || this.n - Math.max(this.ultimaN || 0, this.calibradoN) > RECALIBRAR) {
        this.amp = Math.max(...this.somasRecentes);
        this.calibradoN = this.n;
        this.somasBatidas = [];
      }
      if (this.ultimaN !== null && this.n - this.ultimaN > ESQUECER_INTERVALOS) this.esquecerIntervalos();
      return [onda, this.detectar(onda)];
    }

    esquecerIntervalos() {
      this.ibis = [];
    }

    limiar() {
      return this.somasBatidas.length ? 0.6 * mediana(this.somasBatidas) : 0.5 * this.amp;
    }

    refratario() {
      if (!this.ibis.length) return REFRATARIO_MIN;
      return Math.max(REFRATARIO_MIN, 0.4 * mediana(this.ibis) * FS);
    }

    detectar(onda) {
      if (!this.subindo) {
        const livre = this.ultimaN === null || this.n - this.ultimaN > this.refratario();
        if (livre && this.somaSubidas > this.limiar()) {
          this.subindo = true;
          this.picoSoma = this.somaSubidas;
          this.picoValor = onda;
          this.picoN = this.n;
        }
        return null;
      }
      this.picoSoma = Math.max(this.picoSoma, this.somaSubidas);
      if (onda > this.picoValor) {
        this.picoValor = onda;
        this.picoN = this.n;
      }
      if (this.somaSubidas > 0.3 * this.picoSoma) return null;
      this.subindo = false;
      return this.batida();
    }

    batida() {
      empurrar(this.somasBatidas, this.picoSoma, 4);
      const anterior = this.ultimaN;
      this.ultimaN = this.picoN;
      if (anterior === null) return [this.picoN, null, true];
      const ibi = (this.picoN - anterior) / FS;
      const aceita = IBI_MIN <= ibi && ibi <= IBI_MAX && this.noRitmo(ibi);
      if (aceita) this.ibis = [...this.ibis, ibi].slice(-8);
      return [this.picoN, arredondar(ibi, 3), aceita];
    }

    noRitmo(ibi) {
      if (this.ibis.length < 4) return true;
      const m = mediana(this.ibis);
      if (Math.abs(ibi - m) <= 0.35 * m) {
        this.rejeitadas = 0;
        return true;
      }
      this.rejeitadas += 1;
      if (this.rejeitadas >= 3) {
        this.ibis = [];
        this.rejeitadas = 0;
        return true;
      }
      return false;
    }
  }

  class Frequencia {
    constructor() {
      this.zerar();
    }

    zerar() {
      this.ibis = [];
      this.ultimaN = null;
    }

    batida(n, intervalo) {
      empurrar(this.ibis, intervalo, 8);
      this.ultimaN = n;
    }

    bpm(n) {
      if (this.ibis.length < 3 || n - this.ultimaN > SEGURAR_BPM) return null;
      return arredondar(60 / mediana(this.ibis));
    }

    idade(n) {
      return Math.trunc((n - this.ultimaN) / FS);
    }
  }

  function padronizar(trecho) {
    const m = media(trecho), d = desvio(trecho);
    return d ? trecho.map((v) => (v - m) / d) : null;
  }

  class Qualidade {
    constructor() {
      this.zerar();
    }

    zerar() {
      this.ondas = [];
      this.formatos = [];
      this.notas = [];
      this.pendentes = [];
      this.anterior = null;
      this.boa = false;
    }

    amostra(n, onda) {
      empurrar(this.ondas, [n, onda], 3 * FS);
      while (this.pendentes.length && n >= this.pendentes[0] + DEPOIS_DO_PICO + ATRASO_DETECCAO) {
        const pico = this.pendentes.shift();
        this.avaliar(pico, this.pendentes.length ? this.pendentes[0] : null);
      }
    }

    batida(picoN) {
      this.pendentes.push(picoN);
    }

    trecho(pico, proximo) {
      let inicio = -ANTES_DO_PICO, fim = DEPOIS_DO_PICO;
      if (this.anterior !== null) inicio = Math.max(inicio, this.anterior + MARGEM_VIZINHA - pico);
      if (proximo !== null) fim = Math.min(fim, proximo - MARGEM_VIZINHA - pico);
      const trecho = new Map();
      for (const [n, onda] of this.ondas) {
        if (inicio <= n - pico && n - pico < fim) trecho.set(n - pico, onda);
      }
      if (fim - inicio < TRECHO_MINIMO || trecho.size !== fim - inicio) return null;
      const valores = padronizar([...trecho.values()]);
      if (!valores) return null;
      const deslocamentos = [...trecho.keys()];
      return new Map(deslocamentos.map((d, i) => [d, valores[i]]));
    }

    colunas() {
      const colunas = new Map();
      for (const antigo of this.formatos) {
        for (const [deslocamento, valor] of antigo) {
          if (!colunas.has(deslocamento)) colunas.set(deslocamento, []);
          colunas.get(deslocamento).push(valor);
        }
      }
      return colunas;
    }

    assimetria() {
      const colunas = this.colunas();
      const lado = (de, ate) => {
        const medias = [];
        for (let d = de; d < ate; d++) {
          const coluna = colunas.get(d);
          if (coluna && coluna.length >= 2) medias.push(media(coluna));
        }
        return medias;
      };
      const antes = lado(-LADO_ASSIMETRIA, 0), depois = lado(1, LADO_ASSIMETRIA + 1);
      if (!antes.length || !depois.length) return 0;
      return media(depois) - media(antes);
    }

    nota(formato) {
      const colunas = this.colunas();
      const comuns = [...formato.keys()].filter((d) => (colunas.get(d) || []).length >= 2);
      if (comuns.length < TRECHO_MINIMO) return null;
      const deste = padronizar(comuns.map((d) => formato.get(d)));
      const molde = padronizar(comuns.map((d) => media(colunas.get(d))));
      if (!deste || !molde) return null;
      return media(deste.map((a, i) => a * molde[i]));
    }

    avaliar(pico, proximo) {
      const formato = this.trecho(pico, proximo);
      this.anterior = pico;
      if (formato === null) return;
      if (this.formatos.length < 3) {
        this.formatos.push(formato);
        return;
      }
      const nota = this.nota(formato);
      if (nota === null) return;
      empurrar(this.notas, nota, 6);
      if (nota >= QUALIDADE_RUIM) empurrar(this.formatos, formato, 8);
      const notaMediana = mediana(this.notas);
      const formatoDePulso = this.assimetria() >= ASSIMETRIA_MINIMA;
      if (notaMediana >= QUALIDADE_BOA && formatoDePulso) this.boa = true;
      else if (notaMediana < QUALIDADE_RUIM || !formatoDePulso) this.boa = false;
      if (this.notas.length === 6 && Math.max(...this.notas) < QUALIDADE_RUIM) {
        this.formatos = [];
        this.notas = [];
      }
    }
  }

  const spo2Maxim = (razao) => -45.06 * razao * razao + 30.354 * razao + 94.845;

  function pulsatil(filtrado, bruto) {
    const ultimo = filtrado.length - 1;
    const resto = filtrado.map((v, k) => v - (filtrado[0] + ((filtrado[ultimo] - filtrado[0]) * k) / ultimo));
    return Math.sqrt(media(resto.map((v) => v * v))) / media(bruto);
  }

  class Oxigenacao {
    constructor() {
      this.zerar();
    }

    zerar() {
      this.amostras = [];
      this.filtros = null;
      this.razoes = [];
      this.ultimoPico = null;
      this.spo2 = null;
    }

    amostra(n, vermelho, infra) {
      if (this.filtros === null) this.filtros = [new PassaFaixa(vermelho), new PassaFaixa(infra)];
      const filtrados = [this.filtros[0].filtrar(vermelho), this.filtros[1].filtrar(infra)];
      empurrar(this.amostras, [n, filtrados[0], filtrados[1], vermelho, infra], 3 * FS);
    }

    batida(picoN) {
      const anterior = this.ultimoPico;
      this.ultimoPico = picoN;
      if (anterior === null) return;
      if (!(IBI_MIN * FS <= picoN - anterior && picoN - anterior <= IBI_MAX * FS)) return;
      const ciclo = this.amostras.filter((a) => anterior <= a[0] && a[0] <= picoN);
      const infra = pulsatil(ciclo.map((a) => a[2]), ciclo.map((a) => a[4]));
      if (!infra) return;
      const razao = pulsatil(ciclo.map((a) => a[1]), ciclo.map((a) => a[3])) / infra;
      if (!(0.2 <= razao && razao <= 1.6)) return;
      empurrar(this.razoes, razao, 5);
      if (this.razoes.length >= 3) this.spo2 = arredondar(Math.min(100, spo2Maxim(mediana(this.razoes))));
    }
  }

  function pontosDeVirada(valores) {
    let viradas = 0;
    for (let i = 0; i + 2 < valores.length; i++) {
      if ((valores[i + 1] - valores[i]) * (valores[i + 1] - valores[i + 2]) > 0) viradas++;
    }
    return viradas;
  }

  function entropia(valores, cortar) {
    const ordenados = [...valores].sort((a, b) => a - b).slice(cortar, valores.length - cortar);
    const menor = ordenados[0], maior = ordenados[ordenados.length - 1];
    if (maior === menor) return 0;
    const contagem = new Array(16).fill(0);
    for (const valor of ordenados) contagem[Math.min(15, Math.trunc(((valor - menor) / (maior - menor)) * 16))] += 1;
    const total = ordenados.length;
    let soma = 0;
    for (const c of contagem) if (c) soma += (c / total) * Math.log(c / total);
    return -soma / Math.log(16);
  }

  function entropiaAmostral(valores, m = 2, tolerancia = 0.2) {
    const r = tolerancia * desvio(valores);
    const parecidos = (tamanho) => {
      const moldes = [];
      for (let i = 0; i < valores.length - m; i++) moldes.push(valores.slice(i, i + tamanho));
      let iguais = 0;
      for (let i = 0; i < moldes.length; i++) {
        for (let j = i + 1; j < moldes.length; j++) {
          const a = moldes[i], b = moldes[j];
          let maior = 0;
          for (let k = 0; k < Math.min(a.length, b.length); k++) maior = Math.max(maior, Math.abs(a[k] - b[k]));
          if (maior <= r) iguais++;
        }
      }
      return iguais;
    };
    const maiores = parecidos(m + 1), menores = parecidos(m);
    if (!maiores || !menores) return Infinity;
    return -Math.log(maiores / menores);
  }

  function foraDoRitmo(intervalos) {
    const marcados = [];
    intervalos.forEach((intervalo, i) => {
      const vizinhos = intervalos.slice(Math.max(0, i - 5), i).concat(intervalos.slice(i + 2, i + 7));
      if (vizinhos.length < 4) return;
      const local = mediana(vizinhos);
      const antecipada = i + 1 < intervalos.length && intervalo < 0.8 * local && intervalos[i + 1] > 1.1 * local;
      if (antecipada || intervalo > 1.6 * local) marcados.push(i);
    });
    return marcados;
  }

  function faixaDeFrequencia(bpm) {
    if (bpm === null) return null;
    if (bpm < 50) return "baixa";
    if (bpm > 100) return "alta";
    return null;
  }

  class Ritmo {
    constructor() {
      this.intervalos = [];
    }

    zerar() {
      this.intervalos = [];
    }

    batida(intervalo) {
      if (intervalo !== null && 0.3 <= intervalo && intervalo <= 3.0) empurrar(this.intervalos, intervalo, JANELA_RITMO);
    }

    resumo(bpm) {
      const intervalos = [...this.intervalos];
      const resumo = {
        batidas: intervalos.length, minimo: MINIMO_RITMO, frequencia: faixaDeFrequencia(bpm),
        intervalos: intervalos.map((v) => arredondar(v, 3)), marcados: [],
      };
      if (intervalos.length < MINIMO_RITMO) return { ...resumo, classe: "coletando" };
      const m = media(intervalos);
      const quadrados = intervalos.slice(1).map((b, i) => (b - intervalos[i]) ** 2);
      const variacao = Math.sqrt(media(quadrados)) / m;
      const virada = pontosDeVirada(intervalos) / intervalos.length;
      const marcados = foraDoRitmo(intervalos);
      const imprevisivel = entropiaAmostral(intervalos) >= 1.0;
      Object.assign(resumo, {
        rmssd_ms: arredondar(variacao * m * 1000), marcados, respiracao: variacao >= 0.05 && !imprevisivel,
      });
      const espalhados = entropia(intervalos, Math.trunc(intervalos.length / 16)) >= 0.7;
      if (variacao >= 0.1 && 0.54 <= virada && virada <= 0.77 && espalhados && imprevisivel) {
        return { ...resumo, classe: "irregular" };
      }
      return { ...resumo, classe: marcados.length ? "fora" : "regular" };
    }
  }

  function variacaoDosEixos(amostras) {
    return Math.max(...[1, 2, 3].map((eixo) => desvio(amostras.map((a) => a[eixo]))));
  }

  class Movimento {
    constructor() {
      this.ultimoSegundo = [];
      this.ultimosDez = [];
      this.agoraMs = this.mexeuMs = null;
    }

    amostra(ms, x, y, z) {
      this.ultimoSegundo.push([ms, x, y, z]);
      this.ultimosDez.push([ms, Math.sqrt(x * x + y * y + z * z)]);
      while (ms - this.ultimoSegundo[0][0] > 1000) this.ultimoSegundo.shift();
      while (ms - this.ultimosDez[0][0] > 10000) this.ultimosDez.shift();
      this.agoraMs = ms;
      if (variacaoDosEixos(this.ultimoSegundo) >= LIMIAR_PPG) this.mexeuMs = ms;
    }

    get assentando() {
      return this.mexeuMs !== null && this.agoraMs - this.mexeuMs < SOSSEGO_MS;
    }

    resumo() {
      if (!this.ultimoSegundo.length) return null;
      const [, x, y, z] = this.ultimoSegundo[this.ultimoSegundo.length - 1];
      return {
        x: arredondar(x, 2), y: arredondar(y, 2), z: arredondar(z, 2),
        mexendo: variacaoDosEixos(this.ultimoSegundo) >= LIMIAR_MOVIMENTO, assentando: this.assentando,
        pico: arredondar(Math.max(...this.ultimosDez.map((a) => a[1])), 2),
      };
    }
  }

  class Botao {
    constructor() {
      this.ligado = this.tocando = false;
      this.toques = 0;
      this.desde = 0;
      this.sos = null;
    }

    mudou(tocando) {
      this.ligado = true;
      if (tocando && !this.tocando) {
        this.toques += 1;
        this.desde = agora();
      }
      this.tocando = tocando;
    }

    sosAcionado() {
      this.sos = new Date().toLocaleTimeString("pt-BR");
    }

    resumo() {
      return {
        ligado: this.ligado, tocando: this.tocando, toques: this.toques, sos: this.sos,
        segurando: this.tocando ? arredondar(agora() - this.desde, 1) : null,
      };
    }
  }

  const numero = (campo) => (campo.trim() === "" ? NaN : Number(campo));

  class Transmissao {
    constructor() {
      this.pulso = new Pulso();
      this.qualidade = new Qualidade();
      this.oxigenacao = new Oxigenacao();
      this.ritmo = new Ritmo();
      this.movimento = new Movimento();
      this.botao = new Botao();
      this.frequencia = new Frequencia();
      this.resumoRitmo = this.ritmo.resumo(null);
      this.anteriorBoa = false;
      this.temperatura = null;
      this.itens = [];
    }

    get sinalBom() {
      return this.qualidade.boa && !this.movimento.assentando;
    }

    get estado() {
      const estado = this.pulso.estado;
      if ((estado === "medindo" || estado === "instavel") && !this.sinalBom) return "sinal-fraco";
      return estado;
    }

    get bpm() {
      return this.frequencia.bpm(this.pulso.n);
    }

    amostra(vermelho, ir) {
      const [onda, detectada] = this.pulso.amostra(ir);
      if (this.pulso.dedoDesde === null) {
        this.oxigenacao.zerar();
        this.qualidade.zerar();
        this.frequencia.zerar();
        this.anteriorBoa = false;
        if (this.ritmo.intervalos.length) {
          this.ritmo.zerar();
          this.resumoRitmo = this.ritmo.resumo(null);
        }
      } else {
        this.oxigenacao.amostra(this.pulso.n, vermelho, ir);
        this.qualidade.amostra(this.pulso.n, onda);
      }
      const batida = detectada ? this.registrarBatida(detectada) : null;
      this.itens.push(["p", this.pulso.n, ir, arredondar(onda, 1), batida]);
    }

    aceleracao(ms, x, y, z) {
      this.movimento.amostra(ms, x, y, z);
      if (this.movimento.assentando) this.pulso.esquecerIntervalos();
      this.itens.push(["a", ms, arredondar(x, 3), arredondar(y, 3), arredondar(z, 3)]);
    }

    registrarBatida(batida) {
      this.qualidade.batida(batida[0]);
      const anteriorBoa = this.anteriorBoa;
      this.anteriorBoa = this.sinalBom;
      if (!this.anteriorBoa) return null;
      this.oxigenacao.batida(batida[0]);
      if (!anteriorBoa) return batida;
      if (batida[1] !== null && batida[2]) this.frequencia.batida(batida[0], batida[1]);
      this.ritmo.batida(batida[1]);
      this.resumoRitmo = this.ritmo.resumo(this.bpm);
      return batida;
    }

    registrarLinha(linha) {
      const [tipo, ...campos] = linha.split(",");
      const numeros = campos.map(numero);
      if (!campos.length || numeros.some(Number.isNaN)) return false;
      if (tipo === "p" && numeros.length === 2) this.amostra(Math.trunc(numeros[0]), Math.trunc(numeros[1]));
      else if (tipo === "a" && numeros.length === 4) {
        this.aceleracao(Math.trunc(numeros[0]), numeros[1] / 1000, numeros[2] / 1000, numeros[3] / 1000);
      } else if (tipo === "t" && numeros.length === 1) this.temperatura = arredondar(numeros[0], 1);
      else if (tipo === "b" && numeros.length === 1) this.botao.mudou(Boolean(numeros[0]));
      else if (tipo === "s" && numeros.length === 1) this.botao.sosAcionado();
      else return false;
      return true;
    }

    // Igual ao Pagina._lote do monitor.py.
    lote(linhas) {
      for (const linha of linhas) {
        if (linha.trim()) this.registrarLinha(linha.trim());
      }
      const itens = this.itens;
      this.itens = [];
      const pulso = itens.filter((item) => item[0] === "p").map((item) => item.slice(1));
      return {
        n: pulso.length ? pulso[0][0] : null,
        ir: pulso.map((item) => item[1]),
        onda: pulso.map((item) => item[2]),
        batidas: pulso.map((item) => item[3]).filter(Boolean),
        acel: itens.filter((item) => item[0] === "a").map((item) => item.slice(1)),
        bpm: this.bpm,
        bpm_idade: this.bpm ? this.frequencia.idade(this.pulso.n) : null,
        spo2: this.bpm ? this.oxigenacao.spo2 : null,
        ritmo: this.resumoRitmo,
        estado: this.estado,
        movimento: this.movimento.resumo(),
        temperatura: this.temperatura,
        botao: this.botao.resumo(),
      };
    }
  }

  exportar.FS = FS;
  exportar.Transmissao = Transmissao;
})(typeof module === "object" ? module.exports : (window.Processamento = {}));
