// Rádio Aero: toca a playlist do YouTube pelo player oficial incorporado, em volume baixo, num mini-player.
// Navegadores não deixam tocar som antes de um clique, então a tela de boas-vindas pede um:
// o clique em "Entrar" começa a música do início, com som.

const VIDEO_ID = 'Cz2YCRmDOFk'; // "wake up! it's 2000s again - frutiger aero playlist" (nostalgate)
const PREF_KEY = 'contadores.music';
const VOL_KEY = 'contadores.volume';
const SIZE_KEY = 'contadores.radioExpanded';
const DEFAULT_VOLUME = 20;

const $ = (id) => document.getElementById(id);
const radio = $('radio');
const btn = $('musicBtn');
const slider = $('musicVol');
const sizeBtn = $('radioSize');
const status = $('radioStatus');

let player = null;
let ready = false;
let lastError = null;
let wantPlay = true;
let unlocked = false; // o visitante já clicou em "Entrar"?
let volume = Number(localStorage.getItem(VOL_KEY) ?? DEFAULT_VOLUME);
if (!Number.isFinite(volume)) volume = DEFAULT_VOLUME;
slider.value = String(volume);

function setExpanded(on) {
  radio.classList.toggle('expanded', on);
  sizeBtn.setAttribute('aria-expanded', String(on));
  sizeBtn.title = on ? 'Minimizar rádio' : 'Expandir rádio';
  sizeBtn.setAttribute('aria-label', sizeBtn.title);
  localStorage.setItem(SIZE_KEY, on ? '1' : '0');
}
setExpanded(localStorage.getItem(SIZE_KEY) === '1');
sizeBtn.addEventListener('click', () => setExpanded(!radio.classList.contains('expanded')));

function audible() {
  if (!ready) return false;
  const s = player.getPlayerState();
  return (s === 1 || s === 3) && !player.isMuted() && player.getVolume() > 0;
}

function setUi() {
  const s = ready ? player.getPlayerState() : -1;
  const playing = s === 1 || s === 3;
  const loud = audible();
  radio.classList.toggle('playing', loud);
  radio.classList.toggle('waiting', wantPlay && !loud && !lastError);
  btn.setAttribute('aria-pressed', String(wantPlay));
  let text;
  if (lastError) text = 'indisponível agora';
  else if (!wantPlay) text = 'pausada';
  else if (loud) text = 'tocando';
  else if (playing && player.isMuted()) text = 'sem som';
  else text = 'carregando…';
  status.textContent = text;
  btn.title = wantPlay ? 'Pausar música' : 'Tocar música';
  btn.setAttribute('aria-label', btn.title);
}

function play() {
  if (!ready) return;
  player.setVolume(volume);
  if (unlocked) player.unMute();
  player.playVideo();
  setTimeout(setUi, 400);
}

btn.addEventListener('click', () => {
  unlocked = true;
  wantPlay = !wantPlay;
  localStorage.setItem(PREF_KEY, wantPlay ? 'on' : 'off');
  if (wantPlay) play();
  else if (ready) player.pauseVideo();
  setTimeout(setUi, 300);
});

slider.addEventListener('input', () => {
  volume = Number(slider.value);
  localStorage.setItem(VOL_KEY, String(volume));
  if (ready) { player.setVolume(volume); if (unlocked && volume > 0) player.unMute(); }
  setUi();
});

// Tela de boas-vindas: o clique em "Entrar" é o gesto que libera o som.
const welcome = $('welcome');
function startFromTheTop() {
  player.seekTo(0, true);
  play();
}
$('enterBtn').addEventListener('click', () => {
  unlocked = true;
  wantPlay = true;
  localStorage.setItem(PREF_KEY, 'on');
  welcome.classList.add('leaving');
  setTimeout(() => { welcome.hidden = true; }, 450);
  document.body.classList.remove('locked');
  if (ready) startFromTheTop();
  setUi();
});

const jokes = [
  'Essa opção foi descontinuada junto com o Windows Vista.',
  'Erro 2008: nostalgia não encontrada. Tente o outro botão.',
  'O Clippy diz: parece que você está tentando fugir. Posso ajudar?',
  'Negado. O Pedro já está falando de cripto lá dentro.',
];
let jokeIdx = 0;
$('noBtn').addEventListener('click', () => {
  const hint = $('welcomeJoke');
  hint.textContent = jokes[jokeIdx++ % jokes.length];
  hint.hidden = false;
  $('noBtn').classList.remove('shake'); void $('noBtn').offsetWidth; $('noBtn').classList.add('shake');
});
$('enterBtn').focus();

window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('ytPlayer', {
    host: 'https://www.youtube-nocookie.com',
    videoId: VIDEO_ID,
    width: 356,
    height: 200,
    playerVars: { autoplay: 0, loop: 1, playlist: VIDEO_ID, rel: 0, playsinline: 1 },
    events: {
      onReady() {
        ready = true;
        player.setVolume(volume);
        // Se a pessoa clicou em "Entrar" antes de o player carregar, começa agora.
        if (unlocked && wantPlay) startFromTheTop();
        setUi();
      },
      onStateChange: setUi,
      onError(e) {
        lastError = e.data;
        setUi();
      },
    },
  });
};

const tag = document.createElement('script');
tag.src = 'https://www.youtube.com/iframe_api';
document.head.append(tag);
setUi();

// Gancho para testes automatizados.
window.__radio = {
  state: () => ({
    ready,
    lastError,
    wantPlay,
    unlocked,
    playerState: ready ? player.getPlayerState() : null,
    muted: ready ? player.isMuted() : null,
    volume: ready ? player.getVolume() : null,
    time: ready ? Math.round(player.getCurrentTime()) : null,
  }),
};
