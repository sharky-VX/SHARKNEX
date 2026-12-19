# SHARKNEX · Bot de WhatsApp (Ellen Joe) + panel web

Web negra con login, vinculación por código **SHAR-KNEX**, hasta 90 sub bots personalizables
(banner, nombre, prefijos `/ . # !` o `none`) y 54 comandos en 9 categorías.

## Instalar en Termux
```
pkg update && pkg install nodejs-lts git ffmpeg python yt-dlp
cd sharknex-bot
npm install
npm start
```
En Termux solo se enciende la web: abre `http://localhost:3000`, entra y vincula desde **Vincular**.

## Instalar en un servidor (Ubuntu/Debian)
```
apt install -y nodejs npm ffmpeg python3-pip && pip install -U yt-dlp --break-system-packages
npm install && npm start      # o con pm2:  npm i -g pm2 && pm2 start src/index.js --name sharknex
```
- Pon `PUBLIC_URL` y, si el hosting da el puerto, `PORT` en `.env`.
- **Guarda la carpeta `data/` en un disco persistente** (o apunta `DATA_DIR` a él): ahí están las sesiones de WhatsApp, usuarios y economía. Si se borra, hay que volver a vincular.

## Primer arranque
Se crea la cuenta admin (`ADMIN_USER`, por defecto `sharky`). Si `ADMIN_PASS` está vacío, la contraseña sale **una vez** en la consola. Cámbiala en Perfil.

## Cosas a saber
- `.env` ya trae tu `GEMINI_API_KEY`. No subas `.env` ni `data/` a GitHub.
- Usa el `baileys` oficial (no forks). El código de 8 letras SHAR-KNEX usa la opción de código personalizado; si tu versión no la admite, WhatsApp da un código aleatorio y la web te muestra el que reciba.
- Prefijo `none` en un número personal: cualquier mensaje que empiece con una palabra de comando lo ejecuta. El bot responde también a su propio número.
- Descargas: YouTube/Instagram desde IPs de servidor a veces piden cookies (`YTDLP_COOKIES`). TikTok, Pinterest, anime y gacha usan APIs públicas.
- `FORWARD_ALL=true` hace que todas las respuestas salgan como reenviadas del canal (el menú siempre sale así).
# SHARKNEX
