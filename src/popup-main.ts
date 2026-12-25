import { mount } from "svelte";
import "@/lib/styles/tokens.css";
import PopupPage from "@/components/pages/PopupPage.svelte";

const target = document.getElementById("app");
if (target) {
  mount(PopupPage, { target });
}
