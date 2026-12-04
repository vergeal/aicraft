import { Plugin } from "@aicraft/aix/effect"
import { Effect } from "effect"
import { BrowserRuntime } from "../src/browser.js"
import { BrowserTools } from "../src/tools.js"

// A built-in plugin declares in code what an installed bundle declares in `METAINF`, so the registry has no file to
// read and the display cannot drift from the code that runs.
export default Plugin.define({
  id: "changhong.webwright",
  display: {
    name: "Webwright",
    description: "让 AI 直接操作浏览器：打开网页、点击、填表和抓取内容，不需要安装扩展。",
    category: "automation",
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="7" fill="#3f9446"/><path d="M8 4.4 17 12.4 12.7 13 15.2 18.2 12.4 19.6 9.9 14.4 7 16.8Z" fill="#f4fdf6" stroke="#1c4a22" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    tools: ["webwright.*"],
    skills: [
      {
        id: "webwright",
        name: "Webwright",
        description: "用 `webwright.*` 工具操作专用的 Playwright 浏览器。第一次调用前先加载本技能。",
      },
    ],
  },
  effect: (ctx) =>
    Effect.gen(function* () {
      // The browser starts lazily on the first tool call, so activating the plugin never opens a window.
      const runtime = yield* Effect.acquireRelease(
        Effect.sync(() => BrowserRuntime.create(ctx.options)),
        (value) => Effect.promise(() => value.dispose()),
      )
      yield* BrowserTools.register(ctx, runtime)
    }),
})
