/**
 * Tool definitions and strict server-side input validation.
 * Security invariant: ZERO arbitrary JavaScript eval, ZERO shell/filesystem access,
 * ONLY structured browser interaction primitives over http(s) pages.
 */

export const FORBIDDEN_PROTOCOLS = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "chrome-untrusted:",
  "edge:",
  "about:",
  "view-source:",
  "blob:",
]);

/**
 * Validate that a URL is strictly http:// or https://.
 * Rejects javascript:, file:, chrome://, data:, etc.
 */
export function assertSafeHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error("url must be a non-empty string.");
  }
  const trimmed = rawUrl.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: "${trimmed}"`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Blocked disallowed URL protocol "${parsed.protocol}". Only http:// and https:// are permitted.`
    );
  }
  return parsed.toString();
}

export const TOOL_DEFINITIONS = [
  {
    name: "browser_status",
    description:
      "Check Antigravity-Chrome extension connection status, active permission mode, kill-switch state, and active tab summary.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "browser_list_tabs",
    description:
      "List open browser tabs across windows (tabId, windowId, title, url, active, pinned, status).",
    inputSchema: {
      type: "object",
      properties: {
        currentWindowOnly: {
          type: "boolean",
          description: "If true, only list tabs in the currently focused browser window.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "browser_open_tab",
    description:
      "Open a new Chrome tab and navigate to an http(s):// URL. Waits for initial page load unless waitForLoad is false.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target http:// or https:// URL." },
        active: { type: "boolean", description: "Whether to focus the new tab (default: true)." },
        waitForLoad: { type: "boolean", description: "Wait until tab finishes loading (default: true)." },
      },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "browser_switch_tab",
    description: "Activate and focus an existing Chrome tab by tabId.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Target Chrome tab ID from browser_list_tabs." },
      },
      required: ["tabId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "browser_close_tab",
    description: "Close a specific Chrome tab by tabId.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Tab ID to close." },
      },
      required: ["tabId"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "browser_navigate",
    description: "Navigate the active (or specified) tab to an http(s):// URL and wait for load.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target http:// or https:// URL." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        waitForLoad: { type: "boolean", description: "Wait until page load completes (default: true)." },
      },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "browser_go_back",
    description: "Navigate back one entry in tab history.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "browser_go_forward",
    description: "Navigate forward one entry in tab history.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "browser_reload",
    description: "Reload the active (or specified) tab.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        bypassCache: { type: "boolean", description: "Bypass browser cache (default: false)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "browser_snapshot",
    description:
      "Capture a lightweight, structured interactive DOM & accessibility snapshot of the page. Assigns deterministic element refs (e1, e2, ...) to buttons, links, inputs, password fields, selects, and checkboxes for reliable clicking and typing. Always call this before browser_click or browser_type.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        maxElements: {
          type: "integer",
          minimum: 10,
          maximum: 500,
          description: "Maximum interactive elements to return (default: 150).",
        },
        filterText: {
          type: "string",
          description: "Optional case-insensitive substring to filter elements by label/text/placeholder.",
        },
        includeViewportOnly: {
          type: "boolean",
          description: "Only include elements currently intersecting the viewport (default: false).",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "browser_read_page",
    description:
      "Extract clean readable page metadata, headings, and visible body text from the active (or specified) tab.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        selector: {
          type: "string",
          description: "Optional CSS selector to scope extraction (defaults to document.body).",
        },
        maxChars: {
          type: "integer",
          minimum: 500,
          maximum: 50000,
          description: "Maximum text characters to return (default: 12000).",
        },
        offset: {
          type: "integer",
          minimum: 0,
          description: "Character offset for pagination (default: 0).",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "browser_click",
    description:
      "Click an interactive element identified by its snapshot ref (e.g., 'e12') or a CSS selector. Scrolls into view automatically and dispatches realistic pointer/mouse/click events.",
    inputSchema: {
      type: "object",
      properties: {
        ref: { type: "string", description: "Element ref from browser_snapshot (e.g., 'e5')." },
        selector: { type: "string", description: "Fallback CSS selector if ref is not provided." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        doubleClick: { type: "boolean", description: "Perform a double click (default: false)." },
        button: {
          type: "string",
          enum: ["left", "right"],
          description: "Mouse button (default: 'left').",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "browser_type",
    description:
      "Type or fill text into an input, textarea, password field, or contenteditable element by snapshot ref or CSS selector. Compatible with React/Vue/Angular controlled inputs. Password inputs are automatically masked in local audit logs.",
    inputSchema: {
      type: "object",
      properties: {
        ref: { type: "string", description: "Element ref from browser_snapshot (e.g., 'e3')." },
        selector: { type: "string", description: "Fallback CSS selector if ref is not provided." },
        text: { type: "string", description: "Text to input." },
        clearFirst: { type: "boolean", description: "Clear existing value before typing (default: true)." },
        pressEnter: { type: "boolean", description: "Press Enter / submit form after typing (default: false)." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      required: ["text"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "browser_fill_form",
    description:
      "Batch-fill multiple form fields (text, email, password, checkbox, radio, select) in a single turn and optionally click a submit button. Ideal for automated login and multi-field forms.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
        fields: {
          type: "array",
          minItems: 1,
          maxItems: 30,
          items: {
            type: "object",
            properties: {
              ref: { type: "string", description: "Element ref from browser_snapshot." },
              selector: { type: "string", description: "Fallback CSS selector." },
              value: {
                oneOf: [{ type: "string" }, { type: "boolean" }],
                description: "String value for text/password/select inputs, or boolean for checkboxes/radios.",
              },
            },
            required: ["value"],
            additionalProperties: false,
          },
        },
        submitRef: { type: "string", description: "Optional submit button ref to click after filling." },
        submitSelector: { type: "string", description: "Optional submit button CSS selector to click after filling." },
        pressEnterOnLast: {
          type: "boolean",
          description: "Press Enter on the last filled field if no submit button is given (default: false).",
        },
      },
      required: ["fields"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "browser_select",
    description: "Select an option in a <select> dropdown element by option value or visible label.",
    inputSchema: {
      type: "object",
      properties: {
        ref: { type: "string", description: "Element ref from browser_snapshot." },
        selector: { type: "string", description: "Fallback CSS selector." },
        value: { type: "string", description: "Option value or visible text label to select." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      required: ["value"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "browser_press_key",
    description:
      "Dispatch a keyboard key event (e.g., Enter, Escape, Tab, ArrowDown, Backspace, Space) on the focused or targeted element.",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", description: "Key name (e.g., 'Enter', 'Escape', 'Tab', 'ArrowDown')." },
        ref: { type: "string", description: "Optional element ref to focus first." },
        selector: { type: "string", description: "Optional CSS selector to focus first." },
        ctrlKey: { type: "boolean" },
        shiftKey: { type: "boolean" },
        altKey: { type: "boolean" },
        metaKey: { type: "boolean" },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      required: ["key"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "browser_hover",
    description: "Hover the pointer over an element to reveal tooltips or dropdown menus.",
    inputSchema: {
      type: "object",
      properties: {
        ref: { type: "string", description: "Element ref from browser_snapshot." },
        selector: { type: "string", description: "Fallback CSS selector." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "browser_scroll",
    description: "Scroll the page up/down/top/bottom, by pixel delta, or scroll a specific element into view.",
    inputSchema: {
      type: "object",
      properties: {
        direction: {
          type: "string",
          enum: ["down", "up", "top", "bottom"],
          description: "Direction to scroll (default: 'down').",
        },
        amount: {
          type: "integer",
          minimum: 50,
          maximum: 10000,
          description: "Pixel distance for up/down scrolling (default: 600).",
        },
        ref: { type: "string", description: "Optional element ref to scroll into view." },
        selector: { type: "string", description: "Optional CSS selector to scroll into view." },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "browser_wait_for",
    description:
      "Wait for text to appear/disappear, a CSS selector to exist, or a fixed delay (up to 15000ms).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Wait until this text appears on the page." },
        textGone: { type: "string", description: "Wait until this text disappears from the page." },
        selector: { type: "string", description: "Wait until an element matching this CSS selector exists." },
        delayMs: { type: "integer", minimum: 100, maximum: 15000, description: "Fixed wait in ms." },
        timeoutMs: {
          type: "integer",
          minimum: 500,
          maximum: 20000,
          description: "Max wait timeout in ms (default: 10000).",
        },
        tabId: { type: "integer", description: "Optional tab ID (defaults to active tab)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: "browser_screenshot",
    description:
      "Capture a PNG screenshot of the visible viewport of the active (or specified) tab and return it as an image.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional tab ID (will be activated briefly to capture)." },
        format: { type: "string", enum: ["png", "jpeg"], description: "Image format (default: 'png')." },
        quality: { type: "integer", minimum: 10, maximum: 100, description: "JPEG quality (default: 85)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
];

const TOOL_MAP = new Map(TOOL_DEFINITIONS.map((t) => [t.name, t]));

export function validateToolCall(name, rawArgs) {
  if (!TOOL_MAP.has(name)) {
    throw new Error(`Unknown tool: "${name}"`);
  }
  const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? { ...rawArgs } : {};

  if (args.tabId !== undefined) {
    if (!Number.isInteger(args.tabId) || args.tabId <= 0) {
      throw new Error("tabId must be a positive integer.");
    }
  }

  if (name === "browser_open_tab" || name === "browser_navigate") {
    args.url = assertSafeHttpUrl(args.url);
  }

  if (name === "browser_switch_tab" || name === "browser_close_tab") {
    if (!Number.isInteger(args.tabId) || args.tabId <= 0) {
      throw new Error(`${name} requires a valid positive integer tabId.`);
    }
  }

  if (name === "browser_click" || name === "browser_hover" || name === "browser_select") {
    if (!args.ref && !args.selector) {
      throw new Error(`${name} requires either 'ref' or 'selector'.`);
    }
  }

  if (name === "browser_type") {
    if (!args.ref && !args.selector) {
      throw new Error("browser_type requires either 'ref' or 'selector'.");
    }
    if (typeof args.text !== "string") {
      throw new Error("browser_type requires 'text' as a string.");
    }
    if (args.text.length > 50000) {
      throw new Error("browser_type text exceeds maximum length (50,000 chars).");
    }
  }

  if (name === "browser_fill_form") {
    if (!Array.isArray(args.fields) || args.fields.length === 0 || args.fields.length > 30) {
      throw new Error("browser_fill_form requires 'fields' array with 1 to 30 items.");
    }
    for (const f of args.fields) {
      if (!f || typeof f !== "object" || (!f.ref && !f.selector)) {
        throw new Error("Each field in browser_fill_form must specify 'ref' or 'selector'.");
      }
      if (typeof f.value !== "string" && typeof f.value !== "boolean") {
        throw new Error("Each field value must be a string or boolean.");
      }
    }
  }

  if (name === "browser_press_key") {
    if (typeof args.key !== "string" || !args.key.trim() || args.key.length > 32) {
      throw new Error("browser_press_key requires a valid key name.");
    }
  }

  return args;
}
