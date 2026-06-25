let actx, stream, srcNode, analyser, micGainNode, recorder;
let rafId, vizMode = 'wave', isRecording = false, recStart, recTimer;
let chunks = [], recCount = 0;
let micActive = false;

// --- Gain microfono ---

function setMicGain(v) {
  document.getElementById('mgv').textContent = v + '%';
  if (micGainNode) micGainNode.gain.setTargetAtTime(v / 100, actx.currentTime, 0.01);
  renderCode();
}

// --- Microfono on/off ---

async function toggleMic() {
  if (micActive) { stopMic(); return; }
  await startMic();
}

async function startMic() {
  try {
    document.getElementById('micstatus').textContent = 'In attesa del permesso…';
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, sampleRate: 44100 },
      video: false
    });
  } catch (e) {
    document.getElementById('micstatus').textContent = 'Permesso negato: ' + e.message;
    return;
  }

  actx = new (window.AudioContext || window.webkitAudioContext)();
  srcNode     = actx.createMediaStreamSource(stream);
  micGainNode = actx.createGain();
  micGainNode.gain.value = +document.getElementById('micgain').value / 100;
  analyser    = actx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.8;

  srcNode.connect(micGainNode);
  micGainNode.connect(analyser);
  // NON connesso a actx.destination — evita feedback

  micActive = true;
  document.getElementById('micbtn').textContent = 'Disattiva microfono';
  document.getElementById('micbtn').classList.add('on');
  document.getElementById('sdot').className = 'status-dot active';
  document.getElementById('micstatus').textContent =
    'Microfono attivo — ' + stream.getAudioTracks()[0].label;

  ['vu-panel', 'viz-panel', 'rec-panel'].forEach(id => {
    document.getElementById(id).style.opacity      = '1';
    document.getElementById(id).style.pointerEvents = 'auto';
  });

  startViz();
  renderCode();
}

function stopMic() {
  if (isRecording) stopRec();
  if (rafId)  cancelAnimationFrame(rafId);
  if (stream) stream.getTracks().forEach(t => t.stop());
  if (actx)   actx.close();

  micActive = false;
  document.getElementById('micbtn').textContent = 'Attiva microfono';
  document.getElementById('micbtn').classList.remove('on');
  document.getElementById('sdot').className = 'status-dot';
  document.getElementById('micstatus').textContent = 'Microfono disattivato';

  ['vu-panel', 'viz-panel', 'rec-panel'].forEach(id => {
    document.getElementById(id).style.opacity      = '0.4';
    document.getElementById(id).style.pointerEvents = 'none';
  });

  document.getElementById('dbL').textContent = '—';
  document.getElementById('dbR').textContent = '—';
  document.getElementById('vuL').style.width = '0%';
  document.getElementById('vuR').style.width = '0%';

  const cv = document.getElementById('vizcv');
  cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
}

// --- Visualizzatore ---

function setVizMode(m, btn) {
  vizMode = m;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('sel'));
  btn.classList.add('sel');
}

function startViz() {
  const cv     = document.getElementById('vizcv');
  const bufLen = analyser.frequencyBinCount;
  const timeBuf = new Uint8Array(bufLen);
  const freqBuf = new Uint8Array(bufLen);

  function frame() {
    rafId = requestAnimationFrame(frame);
    cv.width  = cv.offsetWidth * 2;
    cv.height = cv.offsetHeight * 2;
    const c = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    c.clearRect(0, 0, W, H);

    // VU meter RMS
    analyser.getByteTimeDomainData(timeBuf);
    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i++) {
      const v = (timeBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / timeBuf.length);
    const db  = rms > 0 ? Math.max(-60, 20 * Math.log10(rms)) : -60;
    const pct = Math.max(0, Math.min(100, (db + 60) / 60 * 100));
    const color = db > -6 ? '#E24B4A' : db > -18 ? '#EF9F27' : '#1D9E75';

    ['vuL', 'vuR'].forEach(id => {
      document.getElementById(id).style.width      = pct + '%';
      document.getElementById(id).style.background = color;
    });
    document.getElementById('dbL').textContent = db.toFixed(1) + ' dB';
    document.getElementById('dbR').textContent = db.toFixed(1) + ' dB';

    // Waveform
    if (vizMode === 'wave') {
      c.beginPath();
      c.strokeStyle = '#534AB7';
      c.lineWidth   = 2.5;
      timeBuf.forEach((v, i) => {
        const y = (v / 128) * (H / 2);
        i === 0 ? c.moveTo(0, y) : c.lineTo(i * (W / timeBuf.length), y);
      });
      c.stroke();

    // Spettro FFT
    } else {
      analyser.getByteFrequencyData(freqBuf);
      const bw = W / bufLen;
      freqBuf.forEach((v, i) => {
        const h   = (v / 255) * H;
        const hue = Math.round(220 - (v / 255) * 160);
        c.fillStyle = `hsl(${hue},70%,50%)`;
        c.fillRect(i * bw, H - h, Math.max(1, bw - 1), h);
      });
    }
  }

  frame();
}

// --- Registrazione ---

function toggleRec() {
  if (!isRecording) startRec(); else stopRec();
}

function startRec() {
  chunks   = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
  recorder.onstop = saveRecording;
  recorder.start(100);

  isRecording = true;
  recStart    = Date.now();
  document.getElementById('recbtn').textContent = 'Ferma registrazione';
  document.getElementById('recbtn').classList.add('rec');
  document.getElementById('sdot').className = 'status-dot rec';

  recTimer = setInterval(() => {
    const s = Math.floor((Date.now() - recStart) / 1000);
    document.getElementById('rectime').textContent =
      String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }, 500);

  renderCode();
}

function stopRec() {
  recorder.stop();
  isRecording = false;
  clearInterval(recTimer);
  document.getElementById('recbtn').textContent = 'Avvia registrazione';
  document.getElementById('recbtn').classList.remove('rec');
  document.getElementById('sdot').className = 'status-dot active';
  renderCode();
}

function saveRecording() {
  recCount++;
  const blob = new Blob(chunks, { type: 'audio/webm' });
  const url  = URL.createObjectURL(blob);
  const dur  = ((Date.now() - recStart) / 1000).toFixed(1);
  const item = document.createElement('div');
  item.className = 'rec-item';
  item.innerHTML = `<span>#${recCount} &nbsp;${dur}s</span><audio src="${url}" controls></audio>`;
  document.getElementById('recordings').appendChild(item);
}

// --- Codice ---

function renderCode() {
  const gain = document.getElementById('micgain').value;
  const recPart = (isRecording || recCount > 0) ? `
<span class="c">// registrazione con MediaRecorder</span>
<span class="k">const</span> recorder = <span class="k">new</span> MediaRecorder(stream);
<span class="k">const</span> chunks = [];
recorder.ondataavailable = e => chunks.push(e.data);
recorder.onstop = () => {
  <span class="k">const</span> blob = <span class="k">new</span> Blob(chunks, { type: <span class="s">"audio/webm"</span> });
  <span class="k">const</span> url  = URL.createObjectURL(blob);
  audioElement.src = url; <span class="c">// riproduci o scarica</span>
};
recorder.start(); <span class="c">// avvia</span>
recorder.stop();  <span class="c">// ferma e scatta onstop</span>` : '';

  document.getElementById('code').innerHTML =
`<span class="c">// 1. chiedi accesso microfono</span>
<span class="k">const</span> stream = <span class="k">await</span> navigator.mediaDevices.<span class="fn">getUserMedia</span>({
  audio: { echoCancellation: <span class="s">true</span>, noiseSuppression: <span class="s">true</span> },
  video: <span class="s">false</span>
});

<span class="c">// 2. crea nodo sorgente dal stream</span>
<span class="k">const</span> src = ctx.<span class="fn">createMediaStreamSource</span>(stream);

<span class="c">// 3. gain per controllare il volume di input</span>
<span class="k">const</span> micGain = ctx.createGain();
micGain.gain.value = <span class="s">${(gain / 100).toFixed(2)}</span>;

<span class="c">// 4. analisi in tempo reale</span>
<span class="k">const</span> analyser = ctx.createAnalyser();
analyser.fftSize = <span class="s">2048</span>;
analyser.smoothingTimeConstant = <span class="s">0.8</span>;

<span class="c">// grafo: src → gain → analyser (NO destination — evita feedback)</span>
src.connect(micGain);
micGain.connect(analyser);

<span class="c">// lettura dati — waveform</span>
<span class="k">const</span> buf = <span class="k">new</span> Uint8Array(analyser.frequencyBinCount);
analyser.getByteTimeDomainData(buf); <span class="c">// forma d'onda</span>
analyser.getByteFrequencyData(buf);  <span class="c">// spettro FFT</span>

<span class="c">// stop: rilascia il microfono</span>
stream.getTracks().forEach(t => t.stop());${recPart}`;
}

// --- Init ---

renderCode();