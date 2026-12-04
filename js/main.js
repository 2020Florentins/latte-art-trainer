import { startDisplay } from "./display.js";
import { startController } from "./controller.js";

// URLに ?c=部屋コード が付いていればコントローラー、なければ表示側として起動します。
const code = new URLSearchParams(location.search).get("c");
if (code && /^[a-z0-9]{6}$/.test(code)) startController(code);
else startDisplay();
