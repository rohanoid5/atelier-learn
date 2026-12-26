# 11. Settings

## AI provider and runtime info

![Settings, sections 01 and 02](images/settings-top.png)

*Settings, sections 01 and 02.*

| # | What | What it does |
|---|---|---|
| 1 | **Active provider** | Which AI does the work, and where keys are kept (your system keychain). In the browser it says “Coding agent”. |
| 2 | **Tools on this machine** | Copilot, Claude Code, OpenCode, Codex. The browser cannot check these, so it says “Desktop app only”. |
| 3 | **Configure AI Provider** | Opens the drawer where you choose and set up the AI. In the browser you can look but not save. |
| 4 | **Runtime info** | Browser or desktop, where progress is stored, how compiling works. Useful when something is odd; nothing to change here. |

In the desktop app you see whether each tool is installed and signed in:

![The same Settings page in the desktop app](images/desk-settings.png)

*The same Settings page in the desktop app.*

| # | What | What it does |
|---|---|---|
| 1 | **Tools on this machine** | In the desktop app this is a real check. |
| 2 | **Runtime info** | Tauri v2 Desktop, progress stored in SQLite, native compiler. |

## Choosing an AI (desktop app)

This AI is used for compiling, the Mentor, teach-back and project reviews.

![AI Provider drawer: GitHub Copilot](images/drawer-copilot.png)

*AI Provider drawer: GitHub Copilot.*

| # | What | What it does |
|---|---|---|
| 1 | **Who does the work** | GitHub Copilot, Claude Code, OpenCode, Codex, or your own API key. |
| 2 | **Status** | Signed in or not. |
| 3 | **Sign in** | Starts the GitHub sign-in. |
| 4 | **Re-check status** | Use after signing in somewhere else. |
| 5 | **Model** | **Fetch models** loads the list you have access to. Or choose “Custom model ID…”. |
| 6 | **Save** | Nothing changes until you save. |

![AI Provider drawer: a command-line agent (OpenCode here). Claude Code and Codex look the same](images/drawer-cli.png)

*AI Provider drawer: a command-line agent (OpenCode here). Claude Code and Codex look the same.*

| # | What | What it does |
|---|---|---|
| 1 | **Status** | Whether the tool was found, and its version. |
| 2 | **Where it is** | If it is missing you get the install command here instead. |
| 3 | **Model** | Leave on the default if unsure. |

![AI Provider drawer: your own API key](images/drawer-byok.png)

*AI Provider drawer: your own API key.*

| # | What | What it does |
|---|---|---|
| 1 | **Provider** | Anthropic, OpenAI, Gemini (or anything OpenAI-compatible), or Ollama on your own machine. |
| 2 | **Endpoint** | Leave empty unless you use a proxy or your own server. |
| 3 | **API key** | Goes to your system keychain, never into a file. |
| 4 | **Model** | Fetch models after typing the key, or type a model ID. |

| Choose | If you |
|---|---|
| GitHub Copilot | have a Copilot subscription |
| Claude Code, OpenCode, Codex | already use that tool in your terminal |
| Bring Your Own Key | have an API key |
| Ollama (under Bring Your Own Key) | want everything to stay on your machine |

With anything except a local model, the text of your sources is sent to that AI company when you compile. Keep that in mind for private documents.

Your key is kept in the system keychain, not in a file. A saved key can be removed from the same drawer.

## Connections (MCP servers)

MCP is a standard way to let an AI read from other tools. Each "server" here is one connection: GitHub, Atlassian (Confluence and Jira), library docs, or a local folder.

In the desktop app, GitHub Copilot and OpenCode can use these connections when they build a course. Atelier passes them through a filter that hides tools that post, edit, or delete. Claude Code, Codex, and API key providers cannot use them yet, and Settings says so when it applies. This is still being rolled out, so stable releases may not have it yet.

![Settings, section 03, after Test all](images/settings-mcp.png)

*Settings, section 03, after Test all.*

| # | What | What it does |
|---|---|---|
| 1 | **Test all** | Checks every server at once. |
| 2 | **Add MCP server** | Opens a small form. |
| 3 | **Read-only rule** | Tools that create, update, delete, post, push or merge are blocked while compiling. |
| 4 | **Server name** | The ID from `.mcp.json`. |
| 5 | **Status** | Ready, Missing token, Missing path, Auth required, CLI missing, Unreachable, or Unchecked. |
| 6 | **Command** | What gets started. |
| 7 | **Details** | What the test found and what to fix. |
| 8 | **Test / Remove** | **Remove** asks once more, then deletes it from `.mcp.json`. |

| Status | What to do |
|---|---|
| Ready | Nothing |
| Missing token | Set the environment variable it names, then restart the app |
| Missing path | The folder does not exist. Create it or fix the path |
| Auth required | Sign in to that service |
| CLI missing | Install the program it names |
| Unreachable | Check your internet, VPN, or the address |

**Ready** means the program was found and the basics are in place. It is not a full login test.

![Adding an MCP server](images/settings-mcp-add.png)

*Adding an MCP server.*

| # | What | What it does |
|---|---|---|
| 1 | **Server ID** | Any short name. |
| 2 | **Command** | The program to start, usually `npx`. |
| 3 | **Arguments** | Separated by spaces. |
| 4 | **Env var** | Optional. Use a placeholder such as `${GITHUB_READONLY_TOKEN}`, not the real token, because this is saved to a file. |
| 5 | **Save** | Writes it to `.mcp.json`. |

There is no Slack server in the default list. If you want to use Slack channels as a source, add one here.
