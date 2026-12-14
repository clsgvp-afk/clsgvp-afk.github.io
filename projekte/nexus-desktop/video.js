const film = document.querySelector(".nx-film");
const recording = film.querySelector("video");
const playButton = film.querySelector(".nx-play");

// Keep native playback and keyboard controls available even if the script fails.
function startRecording() {
  if (playButton.hidden) return;
  playButton.hidden = true;
  recording.controls = true;
  recording.focus({preventScroll: true});
  recording.play().catch(showDownload);
}

function showDownload() {
  film.parentElement.querySelector(".nx-fallback").hidden = false;
}

recording.addEventListener("error", showDownload);
playButton.addEventListener("click", startRecording);
recording.addEventListener("click", event => {
  if (playButton.hidden) return;
  event.preventDefault();
  startRecording();
});
recording.controls = false;
playButton.hidden = false;
