import { MUSIC_TRACKS } from "@/constants/sound"

const CHANGE_EVENT = "sound:change"
const VOLUME = 0.2

let audio: HTMLAudioElement | null = null
let trackIndex = Math.floor(Math.random() * MUSIC_TRACKS.length)
let playing = false

const randomOtherTrack = () => {
  const offset = 1 + Math.floor(Math.random() * (MUSIC_TRACKS.length - 1))
  return (trackIndex + offset) % MUSIC_TRACKS.length
}

function getAudio() {
  if (audio) return audio
  audio = new Audio()
  audio.preload = "none"
  audio.volume = VOLUME
  audio.src = MUSIC_TRACKS[trackIndex]
  audio.addEventListener("ended", () => {
    trackIndex = randomOtherTrack()
    audio!.src = MUSIC_TRACKS[trackIndex]
    audio!.play().catch(() => setPlaying(false))
  })
  return audio
}

function setPlaying(next: boolean) {
  if (next === playing) return
  playing = next
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT))
}

export const isSoundPlaying = () => playing

export function toggleSound() {
  const player = getAudio()
  if (playing) {
    player.pause()
    setPlaying(false)
    return
  }
  setPlaying(true)
  player.play().catch(() => setPlaying(false))
}

export function onSoundChange(cb: (playing: boolean) => void): () => void {
  const onChange = () => cb(playing)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => window.removeEventListener(CHANGE_EVENT, onChange)
}
