import { createLucideIcon, type IconNode } from "lucide-react";

/**
 * Line icons for categories lucide has nothing for (wig installs, braids,
 * pedicures, tattoos, lashes, eyebrows, locs, makeup,
 * piercings). Drawn on lucide's 24×24 grid for its 2px round
 * stroke, so they sit beside lucide icons and pass through every place a
 * `LucideIcon` goes (including the share card's SVG-to-canvas step). The
 * same drawings are in the mobile app (sheree src/features/spend/CategoryGlyph.tsx).
 */
const NODES = {
  "wig-installs": [
    ["path", { d: "M5 21v-9a7 7 0 0 1 14 0v9", key: "0" }],
    ["path", { d: "M8.5 11.5v2a3.5 3.5 0 0 0 7 0v-2", key: "1" }],
    ["path", { d: "M8.5 11.5c3 0 5.5-1.2 6.5-3.5", key: "2" }],
    ["path", { d: "M9 20.5l.5-3.6", key: "3" }],
    ["path", { d: "M15 20.5l-.5-3.6", key: "4" }],
  ],
  braids: [
    [
      "path",
      { d: "M12 1.5c-3.2.3-5.5 2.2-5.5 4.6 2.5.3 4.5-.6 5.5-2.3", key: "0" },
    ],
    [
      "path",
      { d: "M12 4.6c3.2.3 5.5 2.2 5.5 4.6-2.5.3-4.5-.6-5.5-2.3", key: "1" },
    ],
    [
      "path",
      { d: "M12 7.7c-3.2.3-5.5 2.2-5.5 4.6 2.5.3 4.5-.6 5.5-2.3", key: "2" },
    ],
    [
      "path",
      { d: "M12 10.8c3.2.3 5.5 2.2 5.5 4.6-2.5.3-4.5-.6-5.5-2.3", key: "3" },
    ],
    ["path", { d: "M10.3 17.2h3.4", key: "4" }],
    ["path", { d: "M12 17.2l-2.2 4.8M12 17.2l2.2 4.8", key: "5" }],
  ],
  pedicures: [
    [
      "path",
      {
        d: "M9.3 22.5c-2.3 0-3.5-1.7-3.5-4 0-1.8.8-3 1-4.9.3-2.6 1.8-4.3 4.2-4.3s3.7 1.6 3.7 3.8c0 2.2-1.4 3.6-1.6 5.8-.2 2.2-1.4 3.6-3.8 3.6z",
        key: "0",
      },
    ],
    ["circle", { cx: 8.6, cy: 4.3, r: 1.9, key: "1" }],
    ["circle", { cx: 12.7, cy: 3.6, r: 1.3, key: "2" }],
    ["circle", { cx: 15.9, cy: 4.7, r: 1.1, key: "3" }],
    ["circle", { cx: 18.5, cy: 6.6, r: 1, key: "4" }],
  ],
  tattoos: [
    ["path", { d: "M19.78 4.22L18.01 5.99", key: "0" }],
    [
      "path",
      {
        d: "M17.3 5.28L18.72 6.7A1.5 1.5 0 0 1 18.72 8.82L14.83 12.71A1.5 1.5 0 0 1 12.71 12.71L11.29 11.29A1.5 1.5 0 0 1 11.29 9.17L15.18 5.28A1.5 1.5 0 0 1 17.3 5.28Z",
        key: "1",
      },
    ],
    [
      "path",
      { d: "M10.94 10.94L8.46 13.41L10.59 15.54L13.06 13.06", key: "2" },
    ],
    ["path", { d: "M8.46 13.41L7.4 16.6L10.59 15.54", key: "3" }],
    ["path", { d: "M7.4 16.6L5.64 18.36", key: "4" }],
    [
      "path",
      {
        d: "M18.5 22s-3-1.7-3-3.5a1.5 1.5 0 0 1 3-.5 1.5 1.5 0 0 1 3 .5c0 1.8-3 3.5-3 3.5z",
        key: "5",
      },
    ],
  ],
  lashes: [
    ["path", { d: "M2.5 9C6 14.5 18 14.5 21.5 9", key: "0" }],
    ["path", { d: "M4.1 10.74L2.12 13.25", key: "1" }],
    ["path", { d: "M7.7 12.53L6.8 15.6", key: "2" }],
    ["path", { d: "M12 13.13L12 16.73", key: "3" }],
    ["path", { d: "M16.3 12.53L17.2 15.6", key: "4" }],
    ["path", { d: "M19.9 10.74L21.88 13.25", key: "5" }],
  ],
  eyebrows: [
    [
      "path",
      { d: "M3 10.5c3.5-4.2 10.5-5.6 18-3.2-6.5-.6-12.5.6-18 3.2z", key: "0" },
    ],
    [
      "path",
      {
        d: "M4.5 16.5c2.2-2.8 4.8-4 7.5-4s5.3 1.2 7.5 4c-2.2 2.8-4.8 4-7.5 4s-5.3-1.2-7.5-4z",
        key: "1",
      },
    ],
    ["circle", { cx: 12, cy: 16.5, r: 1.8, key: "2" }],
  ],
  locs: [
    ["path", { d: "M4.5 7c4.2-3.6 10.8-3.6 15 0", key: "0" }],
    [
      "path",
      { d: "M7 7.5v2.2M6.5 11.1v2.2M7 14.7v2.2M6.5 18.3v2.2", key: "1" },
    ],
    [
      "path",
      {
        d: "M12 6.3v2.2M12.4 9.9v2.2M12 13.5v2.2M12.4 17.1v2.2M12 20.7v2.2",
        key: "2",
      },
    ],
    [
      "path",
      { d: "M17 7.5v2.2M17.5 11.1v2.2M17 14.7v2.2M17.5 18.3v2.2", key: "3" },
    ],
  ],
  makeup: [
    [
      "path",
      {
        d: "M9 14h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z",
        key: "0",
      },
    ],
    ["path", { d: "M9 14v-3h6v3", key: "1" }],
    ["path", { d: "M10 11V6.5l4-3.5v8", key: "2" }],
  ],
  piercings: [
    [
      "path",
      {
        d: "M6.5 9a6 6 0 0 1 12 0c0 3.5-2.4 4.6-3.5 6.6-.8 1.5-1.2 3.6-3.6 3.6-1.5 0-2.6-.9-3-2.2",
        key: "0",
      },
    ],
    ["path", { d: "M9.5 9.5a3 3 0 0 1 6 0c0 1.6-1.3 2.4-2.3 2.4", key: "1" }],
    ["circle", { cx: 9.2, cy: 20.6, r: 1.8, key: "2" }],
    ["path", { d: "M17.4 3.4a2.2 2.2 0 0 1 2.7 2.9", key: "3" }],
  ],
} satisfies Record<string, IconNode>;

export const WigInstalls = createLucideIcon(
  "wig-installs",
  NODES["wig-installs"],
);
export const Braids = createLucideIcon("braids", NODES.braids);
export const Pedicures = createLucideIcon("pedicures", NODES.pedicures);
export const Tattoos = createLucideIcon("tattoos", NODES.tattoos);
export const Lashes = createLucideIcon("lashes", NODES.lashes);
export const Eyebrows = createLucideIcon("eyebrows", NODES.eyebrows);
export const Locs = createLucideIcon("locs", NODES.locs);
export const Makeup = createLucideIcon("makeup", NODES.makeup);
export const Piercings = createLucideIcon("piercings", NODES.piercings);
