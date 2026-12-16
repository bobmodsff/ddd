const chat = document.getElementById('chat');
const promptInput = document.getElementById('prompt');
const btnEnviar = document.getElementById('btnEnviar');
const btnLimpar = document.getElementById('btnLimpar');
const btnPersistencia = document.getElementById('btnPersistencia');
const labelPersistencia = document.getElementById('labelPersistencia');
const btnMicrofone = document.getElementById('btnMicrofone');
const btnAoVivo = document.getElementById('btnAoVivo');
const labelAoVivo = document.getElementById('labelAoVivo');
const btnVoz = document.getElementById('btnVoz');
const labelVoz = document.getElementById('labelVoz');
const btnPararVoz = document.getElementById('btnPararVoz');
const voiceStatus = document.getElementById('voiceStatus');
const btnGaleria = document.getElementById('btnGaleria');
const btnCamera = document.getElementById('btnCamera');
const inputGaleria = document.getElementById('inputGaleria');
const inputCamera = document.getElementById('inputCamera');
const imagePreview = document.getElementById('imagePreview');
const imagePreviewImg = document.getElementById('imagePreviewImg');
const btnRemoverFoto = document.getElementById('btnRemoverFoto');
const welcomeCard = document.getElementById('welcomeCard');

const HISTORY_KEY = 'garcia_chat_history';
const HISTORY_PREFERENCE_KEY = 'garcia_persistir_historico';
const VOICE_PREFERENCE_KEY = 'garcia_voz_ativa';
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGE_DATA_URL_LENGTH = 2_800_000;
const IMAGE_NOT_SAVED = '[Imagem enviada anteriormente; arquivo não armazenado]';

let historico = [];
let imagemPendente = null;
let persistenciaAtiva = localStorage.getItem(HISTORY_PREFERENCE_KEY) === 'true';
let vozAtiva = localStorage.getItem(VOICE_PREFERENCE_KEY) === 'true';
let reconhecimento = null;
let ouvindo = false;
let modoAoVivo = false;
let aguardandoRespostaAoVivo = false;
let falaAoVivoAtiva = false;
let requisicaoAtiva = false;

function atualizarStatusVoz(mensagem, ativo = false) {
  voiceStatus.textContent = mensagem;
  voiceStatus.classList.toggle('is-active', ativo);
}

function atualizarControles() {
  btnPersistencia.classList.toggle('active', persistenciaAtiva);
  btnPersistencia.setAttribute('aria-pressed', String(persistenciaAtiva));
  labelPersistencia.textContent = `Histórico: ${persistenciaAtiva ? 'on' : 'off'}`;

  btnVoz.classList.toggle('active', vozAtiva);
  btnVoz.setAttribute('aria-pressed', String(vozAtiva));
  labelVoz.textContent = `Voz IA: ${vozAtiva ? 'on' : 'off'}`;

  btnAoVivo.classList.toggle('active', modoAoVivo);
  btnAoVivo.setAttribute('aria-pressed', String(modoAoVivo));
  labelAoVivo.textContent = modoAoVivo ? 'Encerrar Ao Vivo' : 'Ao Vivo';
  btnAoVivo.title = modoAoVivo ? 'Encerrar o modo de conversa por voz' : 'Iniciar conversa contínua por voz';

  btnMicrofone.classList.toggle('listening', ouvindo && !modoAoVivo);
  btnMicrofone.setAttribute('aria-label', ouvindo ? 'Parar de ouvir' : 'Falar para transcrever');
}

function mostrarWelcome() {
  if (!document.getElementById('welcomeCard')) {
    chat.appendChild(welcomeCard.cloneNode(true));
  }
}

function limparChat() {
  encerrarModoAoVivo(false);
  pararFala();
  historico = [];
  removerImagemPendente();
  chat.innerHTML = '';
  mostrarWelcome();
  if (!persistenciaAtiva) {
    atualizarStatusVoz('Conversa limpa');
  } else {
    salvarHistorico();
    atualizarStatusVoz('Conversa limpa; o histórico salvo foi removido');
  }
}

function escaparHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatarResposta(texto) {
  const partes = texto.split(/```([\w.+-]*)\n([\s\S]*?)```/g);
  let html = '';

  for (let i = 0; i < partes.length; i += 3) {
    let blocoTexto = escaparHtml(partes[i] || '');
    blocoTexto = blocoTexto
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br>');
    html += blocoTexto;

    if (i + 2 < partes.length) {
      const lang = escaparHtml(partes[i + 1] || 'código') || 'código';
      const codigoEscapado = escaparHtml(partes[i + 2] || '');
      html += `
        <div class="code-block">
          <div class="code-header">
            <span>${lang}</span>
            <button class="btn-copy-code" type="button">Copiar</button>
          </div>
          <pre><code>${codigoEscapado}</code></pre>
        </div>
      `;
    }
  }

  return html;
}

async function copiarTexto(texto, botao, rotuloOriginal) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
    } else {
      const campoTemporario = document.createElement('textarea');
      campoTemporario.value = texto;
      campoTemporario.style.position = 'fixed';
      campoTemporario.style.opacity = '0';
      document.body.appendChild(campoTemporario);
      campoTemporario.select();
      const copiado = document.execCommand('copy');
      campoTemporario.remove();
      if (!copiado) throw new Error('O navegador não permitiu copiar para a área de transferência.');
    }

    botao.textContent = 'Copiado!';
    window.setTimeout(() => {
      botao.textContent = rotuloOriginal;
    }, 1400);
  } catch (erro) {
    console.error('Erro ao copiar texto:', erro);
    atualizarStatusVoz('Não foi possível copiar. Verifique a permissão da área de transferência.');
  }
}

function adicionarMensagem(texto, tipo, carregando = false, imagemDataUrl = null) {
  const welcome = document.getElementById('welcomeCard');
  if (welcome) welcome.remove();

  const row = document.createElement('div');
  row.className = `msg-row ${tipo}`;

  if (tipo === 'ia') {
    const badge = document.createElement('div');
    badge.className = 'ia-badge';
    badge.textContent = 'G';
    row.appendChild(badge);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg';

  if (carregando) {
    bubble.innerHTML = '<div class="typing" aria-label="Garcia IA está respondendo"><span></span><span></span><span></span></div>';
  } else if (tipo === 'user') {
    if (imagemDataUrl) {
      const imagem = document.createElement('img');
      imagem.className = 'message-image';
      imagem.src = imagemDataUrl;
      imagem.alt = 'Foto enviada na conversa';
      bubble.appendChild(imagem);
    }
    const textoMensagem = document.createElement('div');
    textoMensagem.className = 'message-text';
    textoMensagem.textContent = texto;
    bubble.appendChild(textoMensagem);
  } else {
    bubble.appendChild(criarConteudoResposta(texto));
    bubble.appendChild(criarAcoesResposta(texto));
  }

  row.appendChild(bubble);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
  return bubble;
}

function criarConteudoResposta(texto) {
  const conteudo = document.createElement('div');
  conteudo.className = 'message-content';
  conteudo.innerHTML = formatarResposta(texto);
  return conteudo;
}

function criarAcoesResposta(texto) {
  const acoes = document.createElement('div');
  acoes.className = 'message-actions';
  const botaoCopiar = document.createElement('button');
  botaoCopiar.className = 'btn-copy-response';
  botaoCopiar.type = 'button';
  botaoCopiar.textContent = 'Copiar resposta';
  botaoCopiar.addEventListener('click', () => copiarTexto(texto, botaoCopiar, 'Copiar resposta'));
  acoes.appendChild(botaoCopiar);
  return acoes;
}

function mostrarResposta(bolha, texto, aviso = '') {
  bolha.classList.remove('error-message');
  bolha.innerHTML = '';
  if (aviso) {
    const nota = document.createElement('div');
    nota.className = 'fallback-note';
    nota.textContent = aviso;
    bolha.appendChild(nota);
  }
  bolha.appendChild(criarConteudoResposta(texto));
  bolha.appendChild(criarAcoesResposta(texto));
  chat.scrollTop = chat.scrollHeight;
}

function mostrarErro(bolha, mensagem) {
  bolha.classList.add('error-message');
  bolha.textContent = '';
  const titulo = document.createElement('strong');
  titulo.textContent = 'Não foi possível concluir: ';
  bolha.append(titulo, document.createTextNode(mensagem));
}

function obterEndpoint() {
  return '/api/gemini';
}

function prepararConteudosGemini() {
  const contents = historico.map((turno) => ({
    role: turno.role,
    parts: turno.parts.map((parte) => ({ ...parte }))
  }));
  let imagemMaisRecenteMantida = false;

  for (let i = contents.length - 1; i >= 0; i -= 1) {
    for (let j = contents[i].parts.length - 1; j >= 0; j -= 1) {
      if (!contents[i].parts[j].inlineData) continue;
      if (!imagemMaisRecenteMantida) {
        imagemMaisRecenteMantida = true;
      } else {
        contents[i].parts[j] = { text: IMAGE_NOT_SAVED };
      }
    }
  }

  return contents;
}

async function solicitarGemini(contents) {
  const respostaHttp = await fetch(obterEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: 'Você é a Garcia IA, uma assistente inteligente, direta, técnica e parceira. Responda sempre em português de forma clara e bem estruturada. Sempre se apresente como Garcia IA quando perguntarem quem é você.'
          }
        ]
      },
      contents
    })
  });

  const rawText = await respostaHttp.text();
  let dados = {};
  if (rawText) {
    try {
      dados = JSON.parse(rawText);
    } catch {
      throw new Error(`HTTP ${respostaHttp.status}: ${rawText.slice(0, 200)}`);
    }
  }

  if (!respostaHttp.ok || dados.error) {
    const detalhe = dados.error?.message || rawText || `Resposta vazia (HTTP ${respostaHttp.status})`;
    const erro = new Error(`HTTP ${respostaHttp.status} - ${detalhe}`);
    erro.status = respostaHttp.status;
    throw erro;
  }

  const texto = dados.candidates?.[0]?.content?.parts
    ?.map((parte) => typeof parte.text === 'string' ? parte.text : '')
    .join('')
    .trim();

  if (!texto) {
    throw new Error('A API não retornou uma resposta de texto.');
  }
  return texto;
}

function erroPareceRejeicaoDeImagem(erro) {
  return /image|inline.?data|media|vision|unsupported|not support|invalid argument|mime.?type|payload|imagem|m[ií]dia/i.test(erro.message)
    || [400, 415, 422].includes(erro.status);
}

function criarHistoricoPersistivel() {
  return historico.map((turno) => ({
    role: turno.role,
    parts: turno.parts.map((parte) => {
      if (typeof parte.text === 'string') return { text: parte.text };
      if (parte.inlineData) return { text: IMAGE_NOT_SAVED };
      return null;
    }).filter(Boolean)
  }));
}

function salvarHistorico() {
  if (!persistenciaAtiva) {
    localStorage.removeItem(HISTORY_KEY);
    return;
  }

  try {
    const paraSalvar = criarHistoricoPersistivel().slice(-40);
    if (paraSalvar[0]?.role === 'model') paraSalvar.shift();
    localStorage.setItem(HISTORY_KEY, JSON.stringify(paraSalvar));
  } catch (erro) {
    console.error('Erro ao salvar histórico local:', erro);
    atualizarStatusVoz('Não foi possível salvar o histórico neste dispositivo.');
  }
}

function restaurarHistorico() {
  if (!persistenciaAtiva) return;

  try {
    const salvo = localStorage.getItem(HISTORY_KEY);
    if (!salvo) return;
    const dados = JSON.parse(salvo);
    if (!Array.isArray(dados)) throw new Error('Formato de histórico inválido.');

    historico = dados.filter((turno) =>
      turno && ['user', 'model'].includes(turno.role) && Array.isArray(turno.parts)
    ).map((turno) => ({
      role: turno.role,
      parts: turno.parts
        .filter((parte) => parte && typeof parte.text === 'string')
        .map((parte) => ({ text: parte.text }))
    })).filter((turno) => turno.parts.length > 0);

    if (historico.length) {
      chat.innerHTML = '';
      historico.forEach((turno) => {
        const texto = turno.parts.map((parte) => parte.text).join('\n');
        adicionarMensagem(texto, turno.role === 'user' ? 'user' : 'ia');
      });
    }
  } catch (erro) {
    console.error('Erro ao restaurar histórico local:', erro);
    localStorage.removeItem(HISTORY_KEY);
    atualizarStatusVoz('O histórico salvo estava inválido e foi removido.');
  }
}

function converterImagemParaEnvio(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = () => reject(new Error('Não foi possível ler esta imagem.'));
    leitor.onload = () => {
      const imagem = new Image();
      imagem.onerror = () => reject(new Error('Este formato de imagem não pôde ser processado pelo navegador.'));
      imagem.onload = () => {
        const maiorLado = Math.max(imagem.naturalWidth, imagem.naturalHeight);
        let escala = Math.min(1, 1600 / maiorLado);
        const canvas = document.createElement('canvas');
        const contexto = canvas.getContext('2d');
        if (!contexto) {
          reject(new Error('Não foi possível preparar esta imagem.'));
          return;
        }

        for (let tentativa = 0; tentativa < 6; tentativa += 1) {
          canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala));
          canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala));
          contexto.fillStyle = '#fff';
          contexto.fillRect(0, 0, canvas.width, canvas.height);
          contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);

          for (const qualidade of [0.82, 0.68, 0.54]) {
            const dataUrl = canvas.toDataURL('image/jpeg', qualidade);
            if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) {
              const separador = dataUrl.indexOf(',');
              resolve({
                dataUrl,
                base64: dataUrl.slice(separador + 1),
                mimeType: 'image/jpeg'
              });
              return;
            }
          }
          escala *= 0.75;
        }

        reject(new Error('Não foi possível reduzir a imagem o suficiente para enviá-la.'));
      };
      imagem.src = String(leitor.result || '');
    };
    leitor.readAsDataURL(arquivo);
  });
}

function atualizarImagemPendente(arquivo) {
  if (!arquivo) return;
  if (!arquivo.type.startsWith('image/')) {
    atualizarStatusVoz('Escolha um arquivo de imagem válido.');
    return;
  }
  if (arquivo.size > MAX_IMAGE_SIZE) {
    atualizarStatusVoz('A imagem original deve ter no máximo 10 MB.');
    return;
  }

  atualizarStatusVoz('Preparando a foto...', true);
  converterImagemParaEnvio(arquivo).then((imagem) => {
    imagemPendente = imagem;
    imagePreviewImg.src = imagem.dataUrl;
    imagePreview.hidden = false;
    atualizarStatusVoz('Foto pronta para enviar', true);
  }).catch((erro) => {
    console.error('Erro ao preparar imagem:', erro);
    atualizarStatusVoz(erro.message);
  });
}

function removerImagemPendente() {
  imagemPendente = null;
  imagePreviewImg.removeAttribute('src');
  imagePreview.hidden = true;
  inputGaleria.value = '';
  inputCamera.value = '';
}

function obterSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function iniciarReconhecimento() {
  const SpeechRecognitionAPI = obterSpeechRecognition();
  if (!SpeechRecognitionAPI) {
    atualizarStatusVoz('Este navegador não oferece reconhecimento de voz. Você ainda pode digitar sua mensagem.');
    return false;
  }
  if (ouvindo) return true;

  const instancia = new SpeechRecognitionAPI();
  instancia.lang = 'pt-BR';
  instancia.continuous = false;
  instancia.interimResults = true;
  instancia.maxAlternatives = 1;
  reconhecimento = instancia;
  let manterStatusAoEncerrar = false;
  ouvindo = true;
  atualizarControles();
  atualizarStatusVoz(modoAoVivo ? 'Ao Vivo: ouvindo você...' : 'Ouvindo... fale agora', true);

  instancia.onresult = (evento) => {
    let transcricao = '';
    for (let i = evento.resultIndex; i < evento.results.length; i += 1) {
      if (evento.results[i].isFinal) transcricao += evento.results[i][0].transcript;
    }
    transcricao = transcricao.trim();
    if (!transcricao) return;

    if (modoAoVivo) {
      aguardandoRespostaAoVivo = true;
      atualizarStatusVoz('Entendi. Enviando sua mensagem...', true);
      enviarMensagem(transcricao, { aoVivo: true }).then((resposta) => {
        if (!modoAoVivo) return;
        if (!resposta) {
          aguardandoRespostaAoVivo = false;
          agendarEscutaAoVivo();
          return;
        }
        falarTexto(resposta, () => {
          if (!modoAoVivo || !aguardandoRespostaAoVivo) return;
          aguardandoRespostaAoVivo = false;
          agendarEscutaAoVivo();
        });
      });
      return;
    }

    const atual = promptInput.value.trim();
    promptInput.value = atual ? `${atual} ${transcricao}` : transcricao;
    ajustarAlturaPrompt();
    promptInput.focus();
    atualizarStatusVoz('Transcrição pronta; revise ou envie sua mensagem.');
  };

  instancia.onerror = (evento) => {
    if (evento.error === 'aborted') return;
    if (evento.error === 'no-speech') {
      manterStatusAoEncerrar = true;
      atualizarStatusVoz('Nenhuma fala detectada. Tente novamente.');
      return;
    }
    manterStatusAoEncerrar = true;
    const mensagens = {
      'not-allowed': 'Permita o acesso ao microfone nas configurações do navegador.',
      'audio-capture': 'Não foi possível acessar um microfone neste dispositivo.',
      'network': 'O reconhecimento de voz está indisponível por problemas de conexão.'
    };
    atualizarStatusVoz(mensagens[evento.error] || 'Não foi possível reconhecer a fala. Tente novamente.');
    if (modoAoVivo && evento.error === 'not-allowed') encerrarModoAoVivo(false);
  };

  instancia.onend = () => {
    if (reconhecimento === instancia) reconhecimento = null;
    ouvindo = false;
    atualizarControles();
    if (modoAoVivo && !aguardandoRespostaAoVivo) agendarEscutaAoVivo();
    else if (!modoAoVivo && !manterStatusAoEncerrar) atualizarStatusVoz('Pronto para conversar');
  };

  try {
    instancia.start();
    return true;
  } catch (erro) {
    reconhecimento = null;
    ouvindo = false;
    atualizarControles();
    console.error('Erro ao iniciar reconhecimento de voz:', erro);
    atualizarStatusVoz('Não foi possível iniciar o microfone. Verifique as permissões.');
    return false;
  }
}

function agendarEscutaAoVivo() {
  if (!modoAoVivo || aguardandoRespostaAoVivo) return;
  window.setTimeout(() => {
    if (modoAoVivo && !aguardandoRespostaAoVivo && !ouvindo) iniciarReconhecimento();
  }, 450);
}

function encerrarModoAoVivo(mostrarStatus = true) {
  modoAoVivo = false;
  aguardandoRespostaAoVivo = false;
  if (reconhecimento) {
    const instancia = reconhecimento;
    reconhecimento = null;
    try {
      instancia.stop();
    } catch (erro) {
      console.error('Erro ao encerrar reconhecimento:', erro);
    }
  }
  ouvindo = false;
  falaAoVivoAtiva = false;
  atualizarControles();
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (mostrarStatus) atualizarStatusVoz('Modo Ao Vivo encerrado');
}

function falarTexto(texto, aoTerminar) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    atualizarStatusVoz('Leitura em voz alta não é suportada neste navegador.');
    if (aoTerminar) aoTerminar();
    return;
  }

  const fala = new SpeechSynthesisUtterance(texto);
  let finalizado = false;
  const finalizar = () => {
    if (finalizado) return;
    finalizado = true;
    falaAoVivoAtiva = false;
    if (aoTerminar) aoTerminar();
    else atualizarStatusVoz('Pronto para conversar');
  };
  fala.lang = 'pt-BR';
  fala.rate = 1;
  fala.pitch = 1;
  fala.onstart = () => {
    falaAoVivoAtiva = Boolean(aoTerminar);
    atualizarStatusVoz('Garcia IA está falando...', true);
  };
  fala.onend = finalizar;
  fala.onerror = (evento) => {
    if (evento.error !== 'canceled' && evento.error !== 'interrupted') {
      atualizarStatusVoz('Não foi possível reproduzir a resposta em voz alta.');
    }
    finalizar();
  };
  window.speechSynthesis.speak(fala);
}

function pararFala() {
  const interrompendoFalaAoVivo = modoAoVivo && falaAoVivoAtiva;
  if (interrompendoFalaAoVivo) {
    aguardandoRespostaAoVivo = false;
    falaAoVivoAtiva = false;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  if (interrompendoFalaAoVivo) {
    agendarEscutaAoVivo();
  } else if (!modoAoVivo) {
    atualizarStatusVoz('Fala interrompida');
  }
}

function ajustarAlturaPrompt() {
  promptInput.style.height = 'auto';
  promptInput.style.height = `${Math.min(promptInput.scrollHeight, 130)}px`;
}

async function enviarMensagem(textoOpcional, opcoes = {}) {
  const textoDigitado = (textoOpcional ?? promptInput.value).trim();
  const imagem = opcoes.aoVivo ? null : imagemPendente;
  const texto = textoDigitado || (imagem ? 'Analise esta imagem.' : '');

  if (!texto && !imagem) return null;
  if (requisicaoAtiva) {
    atualizarStatusVoz('Aguarde a resposta atual antes de enviar outra mensagem.');
    return null;
  }

  requisicaoAtiva = true;
  btnEnviar.disabled = true;
  adicionarMensagem(texto, 'user', false, imagem?.dataUrl || null);
  promptInput.value = '';
  ajustarAlturaPrompt();
  if (imagem) removerImagemPendente();

  const partesUsuario = [{ text: texto }];
  if (imagem) {
    partesUsuario.push({
      inlineData: {
        mimeType: imagem.mimeType,
        data: imagem.base64
      }
    });
  }
  historico.push({ role: 'user', parts: partesUsuario });
  salvarHistorico();

  const bolhaCarregando = adicionarMensagem('', 'ia', true);
  let avisoFallback = '';

  try {
    let textoResposta;
    try {
      textoResposta = await solicitarGemini(prepararConteudosGemini());
    } catch (erro) {
      if (!imagem || !erroPareceRejeicaoDeImagem(erro)) throw erro;

      historico[historico.length - 1] = {
        role: 'user',
        parts: [{ text: texto }, { text: IMAGE_NOT_SAVED }]
      };
      salvarHistorico();
      if (!textoDigitado) {
        throw new Error('Este modelo não aceitou a imagem. Como alternativa, envie uma descrição da foto em texto ou tente outra imagem.');
      }
      avisoFallback = 'O modelo não aceitou a foto. Esta resposta foi gerada somente com o texto; a imagem não foi analisada.';
      textoResposta = await solicitarGemini(prepararConteudosGemini());
    }

    historico.push({
      role: 'model',
      parts: [{ text: textoResposta }]
    });
    salvarHistorico();
    mostrarResposta(bolhaCarregando, textoResposta, avisoFallback);

    if (opcoes.aoVivo) atualizarStatusVoz('Resposta pronta; preparando o próximo turno...', true);
    else if (vozAtiva) falarTexto(textoResposta);
    else if (avisoFallback) atualizarStatusVoz('A foto não foi analisada; a resposta usou somente o texto.');
    return textoResposta;
  } catch (erro) {
    console.error('Erro na solicitação ao Gemini:', erro);
    let mensagem = erro.message || 'Erro desconhecido.';
    if (imagem && !textoDigitado && erroPareceRejeicaoDeImagem(erro)) {
      mensagem = 'Este modelo não aceitou a imagem. Como alternativa, envie uma descrição da foto em texto ou tente outra imagem.';
    }
    mostrarErro(bolhaCarregando, mensagem);
    atualizarStatusVoz(mensagem);
    return null;
  } finally {
    requisicaoAtiva = false;
    btnEnviar.disabled = false;
    chat.scrollTop = chat.scrollHeight;
  }
}

promptInput.addEventListener('input', ajustarAlturaPrompt);

promptInput.addEventListener('keydown', (evento) => {
  if (evento.key === 'Enter' && !evento.shiftKey) {
    evento.preventDefault();
    enviarMensagem();
  }
});

chat.addEventListener('click', (evento) => {
  const chip = evento.target.closest('.chip');
  if (chip && chip.dataset.prompt) enviarMensagem(chip.dataset.prompt);

  const botaoCodigo = evento.target.closest('.btn-copy-code');
  if (botaoCodigo) {
    const codigo = botaoCodigo.closest('.code-block')?.querySelector('pre')?.textContent || '';
    copiarTexto(codigo, botaoCodigo, 'Copiar');
  }
});

btnLimpar.addEventListener('click', limparChat);
btnEnviar.addEventListener('click', () => enviarMensagem());
btnGaleria.addEventListener('click', () => inputGaleria.click());
btnCamera.addEventListener('click', () => inputCamera.click());
inputGaleria.addEventListener('change', () => {
  const arquivo = inputGaleria.files?.[0];
  inputGaleria.value = '';
  atualizarImagemPendente(arquivo);
});
inputCamera.addEventListener('change', () => {
  const arquivo = inputCamera.files?.[0];
  inputCamera.value = '';
  atualizarImagemPendente(arquivo);
});
btnRemoverFoto.addEventListener('click', removerImagemPendente);

btnPersistencia.addEventListener('click', () => {
  persistenciaAtiva = !persistenciaAtiva;
  localStorage.setItem(HISTORY_PREFERENCE_KEY, String(persistenciaAtiva));
  atualizarControles();
  if (persistenciaAtiva) {
    salvarHistorico();
    atualizarStatusVoz('Histórico salvo neste dispositivo. Fotos não são armazenadas.');
  } else {
    localStorage.removeItem(HISTORY_KEY);
    atualizarStatusVoz('Histórico local desativado; a conversa atual continua aberta.');
  }
});

btnMicrofone.addEventListener('click', () => {
  if (modoAoVivo) {
    atualizarStatusVoz('Use “Encerrar Ao Vivo” para sair do modo contínuo.');
    return;
  }
  if (ouvindo && reconhecimento) {
    reconhecimento.stop();
    return;
  }
  iniciarReconhecimento();
});

btnAoVivo.addEventListener('click', () => {
  if (modoAoVivo) {
    encerrarModoAoVivo();
    return;
  }
  if (!obterSpeechRecognition()) {
    atualizarStatusVoz('Este navegador não oferece reconhecimento de voz. Use o campo de texto ou o microfone em um navegador compatível.');
    return;
  }
  modoAoVivo = true;
  atualizarControles();
  atualizarStatusVoz('Modo Ao Vivo iniciado', true);
  iniciarReconhecimento();
});

btnVoz.addEventListener('click', () => {
  vozAtiva = !vozAtiva;
  if (vozAtiva && (!window.speechSynthesis || !window.SpeechSynthesisUtterance)) {
    vozAtiva = false;
    atualizarControles();
    atualizarStatusVoz('Este navegador não oferece leitura em voz alta.');
    return;
  }
  localStorage.setItem(VOICE_PREFERENCE_KEY, String(vozAtiva));
  atualizarControles();
  if (!vozAtiva && window.speechSynthesis) window.speechSynthesis.cancel();
  atualizarStatusVoz(vozAtiva ? 'As próximas respostas serão lidas em voz alta.' : 'Leitura automática de respostas desativada.');
});

btnPararVoz.addEventListener('click', pararFala);

window.addEventListener('beforeunload', () => {
  if (reconhecimento) reconhecimento.stop();
  if (window.speechSynthesis) window.speechSynthesis.cancel();
});

localStorage.removeItem('garcia_api_key');
atualizarControles();
restaurarHistorico();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.error('Erro ao registrar Service Worker:', err);
    });
  });
}
