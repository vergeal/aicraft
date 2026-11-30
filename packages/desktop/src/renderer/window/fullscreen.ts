/** @jsxImportSource react */
import { createStore } from "@aicraft/ui/state"
import { api } from "../api"

// Module state rather than a component hook: the native window is fullscreen or not for the window's whole
// lifetime, and the platform hands this reader to components that render outside any one owner.
const fullscreen = createStore({ value: false })

export const windowFullscreen = () => fullscreen.getState().value
export const windowFullscreenStore = fullscreen

const setWindowFullscreen = (value: boolean) => fullscreen.setState({ value })
api.onWindowFullscreenChanged(setWindowFullscreen)
void api.getWindowFullscreen().then(setWindowFullscreen)
