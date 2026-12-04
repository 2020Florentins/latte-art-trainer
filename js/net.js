// PC(表示側)とiPhone(コントローラー)を WebRTC でつなぎます。
// 接続の仲介(シグナリング)には PeerJS の無料公開サーバーを使います。
// 映像や音声は流さず、1回 100 バイト程度の JSON を毎秒 60 回送るだけです。

const PREFIX = "latteart-v1-";
const AL = "abcdefghjkmnpqrstuvwxyz23456789";
export const newCode = () => Array.from({ length: 6 }, () => AL[Math.floor(Math.random() * AL.length)]).join("");

// 表示側: 部屋を開き、コントローラーからの接続を待つ
export function host(code, { onData, onStatus }) {
  const peer = new window.Peer(PREFIX + code);
  let conn = null;
  peer.on("open", () => onStatus("waiting"));
  peer.on("connection", (c) => {
    if (conn) conn.close();           // 後から来た端末を優先
    conn = c;
    c.on("open", () => onStatus("connected"));
    c.on("data", onData);
    c.on("close", () => { if (conn === c) { conn = null; onStatus("waiting"); } });
  });
  peer.on("error", (e) => onStatus("error", e.type));
  peer.on("disconnected", () => peer.reconnect());
  return { send: (d) => conn && conn.open && conn.send(d), close: () => peer.destroy() };
}

// コントローラー側: 部屋に接続する
export function join(code, { onData, onStatus }) {
  const peer = new window.Peer();
  let conn = null;
  const connect = () => {
    conn = peer.connect(PREFIX + code, { reliable: false, serialization: "json" });
    conn.on("open", () => onStatus("connected"));
    conn.on("data", onData);
    conn.on("close", () => { onStatus("retry"); setTimeout(connect, 1500); });
  };
  peer.on("open", connect);
  peer.on("error", (e) => { onStatus("error", e.type); if (e.type === "peer-unavailable") setTimeout(connect, 2000); });
  return { send: (d) => conn && conn.open && conn.send(d) };
}
