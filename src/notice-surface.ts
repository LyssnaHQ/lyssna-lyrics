import questionMarkup from "./question-dialog.html?raw";
import { stopPropagation } from "./listen";
import supportCss from "./support-links.css?inline";
import noticeCss from "./release-notices.css?inline";
import scrollbars from "./scrollbars.css?inline";
import windowDragCss from "./window-drag.css?inline";

export function noticeSurface(document: Document = window.document) {
  const mount = document.createElement("div");
  mount.className = "lyssna-rewrite-release-notices";
  const shadow = mount.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `${supportCss}${noticeCss}\n${scrollbars}\n${windowDragCss}`;
  const container = document.createElement("div");
  shadow.append(style, container);
  return { mount, container };
}

export function noticeDialog(document: Document, titleId: string, descriptionId: string) {
  const dialog = document.createElement("dialog");
  dialog.className = "release-dialog";
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.setAttribute("aria-describedby", descriptionId);
  return dialog;
}

type Choice = [value: string, label: string];

export function noticeQuestion(
  document: Document, id: string, title: string, description: string,
  secondary: Choice, primary: Choice,
) {
  const titleId = id + "-title";
  const descriptionId = id + "-description";
  const dialog = noticeDialog(document, titleId, descriptionId);
  dialog.innerHTML = questionMarkup;
  const heading = dialog.querySelector("h2")!;
  heading.id = titleId;
  heading.textContent = title;
  const body = dialog.querySelector("p")!;
  body.id = descriptionId;
  body.textContent = description;
  const buttons = dialog.querySelectorAll("button");
  buttons.forEach((button, index) => {
    [button.value, button.textContent] = index ? primary : secondary;
  });
  dialog.onkeydown = stopPropagation;
  return dialog;
}
