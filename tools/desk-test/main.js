const { app, BrowserWindow } = require("electron");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 700, height: 500, show: true, x: 40, y: 40, title: "Test" });
  await w.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><title>ChatGPT</title><main><button>Changer de mode, mode actuel : ChatGPT</button><div contenteditable aria-label="Demander">x</div><button id="send">Démarrer une conversation vocale</button></main>`));
  const js = (c) => w.webContents.executeJavaScript(c);
  const step = (ms, c) => new Promise((r) => setTimeout(() => js(c).then(r), ms));
  await step(9000, `document.getElementById('send').textContent='Arrêter la diffusion en continu'`);       // answering, new chat (generic title)
  await step(4000, `document.title='Marées et Lune'`);                                                       // gets its title mid-answer
  await step(4000, `document.getElementById('send').textContent='Démarrer une conversation vocale'`);      // done
  await step(4000, `document.querySelector('main button').textContent='Changer de mode, mode actuel : Codex'; document.getElementById('send').textContent='Stop'`);  // Codex mode: ignored
  await step(4000, `document.querySelector('main button').textContent='Changer de mode, mode actuel : ChatGPT'; document.getElementById('send').textContent='Arrêter la diffusion en continu'; document.title='Marées et Lune'`);  // second answer, named chat
  await step(4000, `document.getElementById('send').textContent='Démarrer une conversation vocale'`);
  await step(4000, `1`);
  app.quit();
});
