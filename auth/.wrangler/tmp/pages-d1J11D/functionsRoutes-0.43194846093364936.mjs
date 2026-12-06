import { onRequestGet as __callback_js_onRequestGet } from "C:\\Users\\aarin\\forum\\auth\\functions\\callback.js"
import { onRequestGet as __login_js_onRequestGet } from "C:\\Users\\aarin\\forum\\auth\\functions\\login.js"

export const routes = [
    {
      routePath: "/callback",
      mountPath: "/",
      method: "GET",
      middlewares: [],
      modules: [__callback_js_onRequestGet],
    },
  {
      routePath: "/login",
      mountPath: "/",
      method: "GET",
      middlewares: [],
      modules: [__login_js_onRequestGet],
    },
  ]