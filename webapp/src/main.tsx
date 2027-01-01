import { createRoot } from "react-dom/client";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/montserrat";
import "./styles.css";
import App from "./App";
import { GameStoreProvider } from "./state/store";
import { initGomoWebApp } from "./lib/gomo";

initGomoWebApp();

createRoot(document.getElementById("root")!).render(
  <GameStoreProvider>
    <App />
  </GameStoreProvider>,
);
