// Image Editor page entry (in-app layout). Pure-UI Applet: host calls go
// through the Applet's backend methods and `ctx.sdk` in the frame.

import { createElement } from "react";
import { defineApplet } from "@rightplace/applet-sdk/v2";

import App from "./App.js";

const APPLET_ID = "@rightplace/image-editor";

export const IMAGE_EDITOR_APPLET_ID = APPLET_ID;

export const mount = defineApplet({
  id: APPLET_ID,
  bundleId: "rightplace.image-editor",
  methods: [],
  entities: [],
  events: [],
  resourceTypes: ["image_editor"],
  render: ({ ctx, tabPath }) => {
    if (tabPath === "settings" || tabPath === "agent" || tabPath === "automate") return null;
    return createElement(App, { ctx });
  },
}).mount;
