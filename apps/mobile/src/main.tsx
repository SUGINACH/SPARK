import "@spark/ui/styles.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { FieldProvider } from "./field";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FieldProvider>
      <App />
    </FieldProvider>
  </StrictMode>,
);
