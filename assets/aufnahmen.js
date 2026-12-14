// The photos are links first. Enhance them with an accessible zoom view.
const viewer = document.getElementById("aufnahme");
if (viewer && typeof viewer.showModal === "function") {
  const panel = viewer.querySelector(".bild");
  const heading = viewer.querySelector("#bildtitel");
  for (const link of document.querySelectorAll("a.shot")) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.button) return;
      event.preventDefault();
      const image = link.querySelector("img").cloneNode();
      image.loading = "eager";
      heading.textContent = link.getAttribute("aria-label").replace(/ vergrößern$/, "");
      const zoom = document.createElement("button");
      zoom.className = "zoom";
      zoom.type = "button";
      zoom.setAttribute("aria-label", "Originalgröße");
      zoom.setAttribute("aria-pressed", "false");
      const toggle = () => {
        const large = image.classList.toggle("natural");
        zoom.setAttribute("aria-pressed", String(large));
        panel.scrollTo(0, 0);
      };
      zoom.addEventListener("click", toggle);
      zoom.append(image);
      panel.replaceChildren(zoom);
      viewer.showModal();
    });
  }
  viewer.addEventListener("click", event => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener("close", () => panel.replaceChildren());
}
