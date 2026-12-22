# Online Chat

A small, temporary group chat. The Node server serves the page and relays messages to everyone connected to it.

## Run it

1. Install [Node.js](https://nodejs.org/) if it is not already installed.
2. Open a terminal in this folder and run:

   ```powershell
   npm install
   npm start
   ```

3. Open `http://localhost:8080` in your browser.

To let someone on the same Wi-Fi join, share your computer's local network address with port `8080`, for example `http://192.168.1.20:8080`. Allow Node through Windows Firewall if prompted. For people outside your local network, host the server on a public service and put it behind HTTPS; the chat automatically uses a secure WebSocket when opened over HTTPS.

Messages are temporary and are not saved. Anyone who can reach the chat can read and send messages; there are no accounts or moderation tools.

## Test

```powershell
npm test
```
