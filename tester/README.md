# JSLAB tester

Run `npm test` to exercise the visible Electron and Web GUIs with isolated test profiles. The tester runs the two backends in sequence so their windows and input actions can operate independently.

The GUI run stops after the first failure. The tester finishes scenario cleanup, saves the report and transcripts, and exits with a failure status before launching another backend. The report gives the failed test's number and name. Use `--continue-from` to retry it or start at a later test. Continuation opens a fresh test profile. Use the same backend and filters to keep test numbers consistent. After adding or removing scenarios, use the exact test name.

| Location | Responsibility |
| --- | --- |
| `tester.js` | One command for the GUI runs and specialist checks |
| `config.js` | Runner and shared scenario catalog |
| `gui/` | Window drivers, click and keyboard input, waits, error checks, and fixture cleanup |
| `runners/` | Starts the real Electron or Web app and publishes its report |
| `fixtures/` | Isolated external dependencies used by named scenarios |

Test files live in their existing module's `tests` folder. When sharing an existing scenario, register its file in the shared catalog and adapt the scenario in place. Both GUI runners can use the same file even when it also contains host-specific scenarios.

Group assertions that can use the same initialized feature or exported artifact. Give startup, cancellation, failure recovery and persistence across restart their own scenarios when they need independent state. Test observable results and documented contracts. Add checks for internal state when they establish a failure mode that the observable result alone would miss.

Size fixtures for the behavior they exercise. A filesystem traversal test can prove depth-first ordering with files before and after a subdirectory at each level. Use a large fixture when the test needs to cross a real limit or measure behavior at scale.

```text
npm test -- --help
npm test -- --shared
npm test -- --shared --test-module=main
npm test -- --shared --test-tag=command-window
npm test -- --backend=web --test-name=clipboard
npm test -- --test-name=clipboard --test-name=diary
npm test -- --continue-from=electron:42
npm test -- --backend=web --continue-from=42
npm test -- --backend=web "--continue-from=Exact test name"
npm test -- --backend=web --test-list
npm test -- --suite=cli
npm test -- --suite=debugger
```

With both backends selected, `electron:42` starts at Electron test 42 and runs Web from the beginning after Electron succeeds. `web:42` starts at Web test 42. Use `--backend` to restrict continuation to a single backend.

Repeat `--test-name` to run cases matching any of the supplied names in the same visible session. Module and tag filters still apply to that selection.

Both visible runners use Chromium's SwiftShader software renderer by default. Use `--test-hardware-gpu` to let Chromium choose the system GPU.

Use `resizeViewport` for responsive layout checks. It resizes the visible native window on either backend and waits for the page to report the resulting viewport. Call `restoreViewport` in a `finally` block to restore the original window geometry.

`--suite=application` uses the normal visible GUI runner and defaults to Electron. Run `--suite=debugger` to select the MCP debugger scenarios in the visible Electron runner. They connect the real stdio adapter to that application's isolated workspace. The same stop-on-failure and `--continue-from` controls apply.

Run `--suite=runtime-audit` to check the sandbox source boundaries and the Web presentation module registration. A full Web GUI run also runs this source audit before opening the application.

Run `--suite=simulate-runtime` to exercise Simulate in the visible Electron and Web apps. Passing `--bundle=`, `--result=` or `--reference=` selects the dedicated Electron compiler comparison window for a candidate bundle or saved result.

Use `--test-tag=compile-workspace` to exercise the compiler commands from the visible workspace. On Electron, the C test uses `emcc` or an activated SDK through `EMSDK` and `EMSDK_PYTHON`. The Rust test uses an installed toolchain and cached dependencies. Set `JSLAB_GUI_NAPI_HEADERS` to select locally installed Node-API headers for the isolated addon build. The reports give the reason when a toolchain is unavailable. The Web suite exercises workspace input validation and reports the native-only build scenarios as skipped.

The OpenModelica Link scenario uses `omc` on the test host. On Windows, set `OPENMODELICAHOME` to the installed OpenModelica directory if `omc.exe` is outside `PATH`. The Excel Link scenario uses the registered Microsoft Excel COM application and creates a disposable workbook. Both scenarios run from the visible Electron Command Window.

Use rendered controls and observable results. Use `click`, `doubleClick`, `rightClick`, or `shiftClick` for mouse actions. Use `fill` to replace a text field, `selectOption` to change a dropdown, `type` to enter text into a focused control, and `press` for keyboard shortcuts. Wait for the resulting UI state with `waitVisible`, `waitFocused`, or `waitFor`. Submit workspace checks through the actual Command Window. Use `withEditorScript` from the shared tester to open and clean up a temporary script. Keep specialist checks for separate entry points such as the CLI available through `--suite`.

Use `duringManagedClose` around an action that can destroy its native window before Chromium acknowledges the input. Then verify closure and the result of the action.

The `native-renderer-close-gate` fixture holds a real Electron figure close hook while an overlapping action runs. It records each invocation in the disposable profile so tests can count invocations after the native window is gone.

The isolated app's `figureCloseDelivery` control can delay the native close callback until a new workspace has opened a figure with the same window ID. Use it with the actual renderer close hook to verify the replacement stays registered.

Use `native-task-watch-fault` to fail one real Electron task listener registration after the sandbox is ready. The fixture reports the live listener counts, owner registration and occupied task slots so the test can verify that a failed start leaves no registrations behind.

Use `native-task-profile-fault` to delay one real task's profile removal and report a removal failure for another. The fixture accepts only tasks owned by the active test sandbox and releases the held removal during cleanup.

The isolated app's `taskNavigation` control can hold a real child runtime's startup acknowledgement while its owning workspace navigates. The test can verify which navigation retires the job before letting startup finish.

Use `startShutdownTask` and `taskProfiles` in isolated shutdown and crash scenarios to observe an actual task's exit and hold its profile removal. This lets a scenario verify that the application waits for native task cleanup even when the renderer cleanup deadline has elapsed.

Use `native-pty-boundary` with a visible System Terminal. The fixture observes the real shell subscriptions, can deliver a native renderer lifecycle event at a specific point in startup, and can retire the renderer during an output send. The shell itself uses the installed native PTY implementation.

The `native-app-test-report` fixture starts a visible Electron application in list-only test mode. It reads the reports from the real processes and places the reports and test-mode application log in the disposable test profile. The fixture can alter or withhold an Editor report at the IPC boundary. Its optional sandbox module-load fault redirects one import to a missing file in the profile. Sandbox console errors from this launch are copied to the scenario's runtime log. Use `--test-app-timeout=15000` with `--auto-test-app` to set the aggregate report deadline in milliseconds.

Use `withPausedReload` when a scenario needs to act between a window's navigation and startup. It pauses at the selected startup script and resumes the real renderer after the action, including on failure.

The desktop runner uses the normal file-association router with its last-active record inside the isolated profile. A file-open scenario can send requests through the real local endpoint while the Editor reloads.

The isolated app's `editorFileDelivery` control can replace the real Editor during focus and report which file-open messages arrived at the new renderer.

Use the isolated app's `languageDelivery` control to observe Settings language messages before and after retiring the real Editor, Assistant, and Simulate renderers.

Use `sandboxDevTools` in an isolated app to hold actual Developer Tools open and close notifications. Deliver them after resetting the workspace to verify that the replacement debugger keeps control.

Use the isolated app's `nativeSourceMap` control to delay delivery of one real source-map consumer. Release it after retiring the old debugger and check that its mapping resources are destroyed. The live-edit scenario reports a skip when Chromium does not support script source updates.

Use `native-scope-reply` to hold the result after Chromium reads a real local scope. Releasing it after resume verifies that an expired reply cannot change the Workspace.

The isolated app's `nativeInterrupt` control can hold real Chromium pause and cleanup acknowledgements. It can also make the cleanup request produce a Chromium exception so the test can verify that execution remains stopped until reset.

Use the isolated app's `nativeStep` control to observe Chromium pause and resume events, the application's mapped frames, and the stepping commands sent back to Chromium. It can request a real internal pause after the workspace returns to idle.

Use the isolated app's `auxiliaryLifecycle` control to observe native window load failures and close notifications. It can hold a genuine child-window creation or debugger interruption callback across a workspace reset and exercise late output from the replaced renderer while the new workspace is active.

Use `native-app-shutdown` for scenarios that close the whole desktop application. It launches a disposable visible Electron session, records its Command Window output and runtime streams, and verifies process cleanup before deleting the profile. Trigger shutdown with the Main window close control.

Use the isolated session's `withWindow` helper to drive its project Editors during application-wide confirmation. Use `native-latex-retirement` to exercise a real LaTeX Editor renderer exit while a close prompt or cleanup is pending. It holds the original project's cleanup acknowledgement, records the native close, and can verify that a replacement window remains available.

Submit `resetApp()` in the isolated Command Window for relaunch scenarios. The fixture can retire the script Editor's real renderer during confirmation and connect to the new visible application to verify workspace recovery.

The same isolated fixture can crash the visible script Editor before shutdown and retire the native LaTeX window immediately before its close call. Declare the expected shutdown diagnostic in the scenario. The runtime log also checks for Electron delivery errors from sends to retired renderers.

The isolated app's `latexReset` control observes a native workspace compiler process and postpones its cleanup acknowledgement until the scenario releases it. The scenario needs the installed native TeX tools and reports which tools are missing when it skips.

For document retirement scenarios, the isolated fixture can hold Simulate's native load acknowledgement, close the Presentation Editors through their regular window close handler, or retire a specific document window while a confirmation is pending.

The isolated app's `simulateWorkspace` control can hold a native workspace request or fail its send. Use it to verify that retiring either renderer releases the listeners and that closing the Simulate requester cancels a pending animation.

Use the isolated session's `nativeStartupState` observation to check which modules Electron loaded into the main process. Drive the actual operation before reading the state again to verify lazy loading and service reuse.

The isolated `mainCapture` probe holds a real Chromium bitmap until the Main Window closes and records whether it was delivered. Use `native-figure-print` to hold a genuine Chromium PDF result or error until the selected Figure window closes.

Tag workspace assertions with `command-window` so the GUI runner submits their original test bodies through the Command Window. Keep those bodies independent of runner-side imports and variables. Use `await assert.waitFor(predicate, description)` to wait for observable workspace state such as a worker becoming ready. Its polling runs outside workspace timer and Promise accounting. Set `workspace_directory: {}` to receive an isolated directory after the assertion service. The tester creates it in the test profile and removes it after the scenario. Directory `args` can be a JSON-serializable array or a function returning one. Use `verify(assert, value)` to inspect a JSON-serializable result, such as a small generated file encoded in base64, on the runner side. For a test that needs an existing fixture path, pass it to `runWorkspaceTest`.

Use the real application behavior in a scenario. If an external dependency needs an override, implement it in `fixtures/` and select it by name with `gui_overrides`. For a fault that must occur inside the workspace, pass the fixture supplied by the named override as `workspace_fixture` to `runWorkspaceTest`. Its `run` function wraps the scenario in the isolated workspace and receives the fixture's optional `args` ahead of the scenario arguments. Register cleanup before changing the external boundary. Use `gui_requires` and a specific reason to report an unavailable capability. Match deliberate errors with `expected_command_errors` or `expected_runtime_errors`.

Use the `workspace-observation` fixture when a workspace scenario needs to count calls or arrange a race around a real operation. Its observer receives a callback that invokes the original method or constructor with the original arguments. Use `observe.setter(target, name, handler)` for property assignments at a host boundary. Call the supplied callback to let normal operations reach the real implementation. The fixture restores each observed property after the scenario.

Use `native-console-requests` to hold selected Electron console requests before delivery to the sandbox. The fixture can release a request for a real response and observe the WebContents listeners while a request expires, its requesting window closes, or the workspace resets.

Use `native-workspace-events` to record Electron workspace notifications from the live sandbox and replay their original IPC envelopes after that renderer is destroyed. The fixture reports any messages delivered to the Main Window during replay.

Use `browser-request-gate` to hold one Web workspace request before the browser handles it. Drive interruption from the Command Window and release the original request to verify how the application handles late delivery.

Use `browser-reply-interruption` when a test needs to interrupt a Web request after the browser has created the reply. The fixture invokes the Command Window’s interruption handler and waits for the real worker to abandon the reply while the browser still owns its resources.

Use `browser-worker-ui-reply-gate` to delay one real Web worker UI failure until a later reply arrives. It can replay the original reply after settlement to check that the worker ignores expired responses.

Use `browser-worker-figure-frame-gate` to hold a real plot update acknowledgement after the figure begins waiting for a frame. The figure stays active so later worker UI requests can be checked through the visible application.

Use `browser-worker-transport-fault` to make the browser reject both a UI reply and its failure response during native message cloning. The fixture also observes termination and lets a scenario verify that a retired worker releases a late transferred port.

Use `browser-worker-startup-fault` to exercise native cloning failures or the real worker's message decoding error handler during initialization. Retry through the visible Command Window after the application releases the failed startup.

Use the Web runner's `withOmittedDocumentHeaders` helper to exercise hosting without cross-origin isolation. It omits selected headers from one real loopback document response and leaves the normal hosting headers in place for the rest of the session.

Use `browser-promise-delivery` to observe fulfilled Web promise replies or arrange a cloning failure in the actual worker transport. The fixture targets only the browser objects supplied by the scenario.

Use `browser-listener-removal-fault` to make one removal fail on a real managed Web element. The fixture leaves other native registrations untouched and releases the failed listener when the scenario ends.

Use `browser-window-callback-gate` to hold callbacks from one actual managed Web window. Close the window through its visible control and release its callbacks to check that the worker drops retired deliveries and frees their arguments. The gate also accepts scheduled callbacks so scenarios can observe how intervals behave while a tick is waiting for the worker.

Use `browser-scheduler-completion-gate` to hold native frame and idle completions before they reach the bridge. The browser still assigns and schedules the real handles, so scenarios can exercise cancellation when the same number is used by different callback types or windows.

JSLAB retains bound references to methods on `jsl.inter` during startup. To control an external response, observe the underlying host API, such as Electron's `ipcRenderer.invoke` or Node's `child_process.execSync`, and limit the override to the request under test.

Use `serial-hardware` for serial tests that need known devices, writes, or failures. It supplies the physical-device boundary through the desktop serial binding or through Web Serial. Use `withSerialTerminal` when a scenario needs to drive the visible terminal while the fixture supplies received bytes and records writes. The helper closes the window and releases the device when the scenario finishes.

Use `pauseClose` and `resumeClose` on `serial-hardware` to delay device closure while checking how the real application handles overlapping cleanup requests. Use `tcp-silent-peer` to inspect bytes on each real client connection and send protocol-specific replies from the runner.

For Web Serial, `setBrowserDevices` changes which physical ports discovery returns and can give both devices the same USB identifiers. `disconnectBrowserDevice` fires the unplug event. `replaceBrowserReader` reports a device read error and provides a real replacement stream.

Use `web_ui_workspace: true` with `runWorkspaceTest` for scenarios that need an object from another browser window. The tester sends the scenario to the evaluation API of the visible Web app's UI iframe and reads the outcome from the Command Window transcript. Ordinary Web commands use the isolated worker.

Use `native-save-picker` for desktop serial log scenarios that need to accept a selection after a window or workspace closes. The fixture returns paths inside the isolated profile. The application still handles cancellation and writes the selected file.

Use `video-call-loopback` to connect a native TCP peer to a real JSLAB video call on loopback and control when signaling bytes are sent. Use `video-call-media` to delay the delivery of real Chromium media tracks while keeping preview creation, shutdown, and track cleanup in the application.

Use `device-media` for camera, microphone and recording scenarios. It delivers streams from Chromium canvases and audio contexts, supports pending permissions and device disconnection, and observes native track, reader, waveform and recorder activity. JSLAB still creates and closes its own previews, frame readers and recorders.

The browser media fixture can hold a decoded frame while observing the actual read timer, report a failed track-listener removal, or deliver a recorder error during the native stop call. Use `media-shutdown-faults` to report failures from the live reader, recorder, track and audio context when the sandbox resets.

Device media scenarios can request a `workspace_directory` when they need to write or read files during capture. The tester supplies a disposable directory alongside the media fixture.

Use `recording-save-picker` to hold a video save selection on either backend. Electron writes inside the isolated profile and Web writes to an origin-private file. The `recording-save-writer` override holds the browser's real writable stream so a scenario can exercise cancellation after the file opens.

Use `file-picker` for file and directory selection from the GUI or workspace. It provides isolated paths on Electron and real origin-private handles on Web. A scenario can hold and release a selection while the application closes a tab or interrupts a command. Use `paths` to find the fixture files and `seed-directory` to prepare a project in the selected folder. On Web, `save-writes` counts writer openings and `save-commits` counts successful closes. Wait for a commit before reading a saved file. On Electron, `prepare-window` scopes a picker selection to the named feature window and can supply a destination inside the isolated profile.

Use `browser-save-open-gate` and `browser-save-write-gate` to hold delivery of a real browser file writer or its first write. The fixtures report the writer's abort and completion events and read the saved file after the operation settles.

`seed-directory` accepts paths such as `nested/second.txt` and creates their parent directories. Pass `null` as the content to create an empty directory. Use `workspace-commit-gate` to hold a real browser file writer or a pending deletion and inspect the durable workspace state while the operation is pending. Use `watchWrites` to capture the text sent to the writer and `watchBuffers` to count backing buffers assigned to one file.

Use `simulate-project-picker` when Simulate needs to open a `.jslmo` project from its toolbar. Seed the selected file with project data and use the same picker controls on both backends.

Use `presentation-native-menu` or `latex-native-menu` to select an item from the corresponding Electron popup. Right-click the visible control first. The isolated host observes the actual menu and selects its item callback. Web scenarios click the rendered menu or toolbar controls.

Use `presentation-assets` to serve a test presentation and its assets over loopback. The fixture can release invalid image and video bytes independently so Chromium's real decoder errors reach the viewer in the requested order. Its script and keepalive request counts let a scenario check fallback, caching, and cancellation. It can also hold the bundled MathJax startup before the viewer typesets a slide.

Use `presentation-plot-gate` to delay a real Viewer draw across chart detachment. The fixture can also reject the result after Plotly creates the chart so the scenario can check how the Viewer releases it.

Use `cesium-flight-delivery` to delay replies from flights started by the real Cesium viewer. Release each reply after replacing its flight, removing its entity, or closing its renderer to check which failures the application reports.

Use `cesium-terrain` for `geoglobe` initialization, close, and reopen scenarios. It supplies Cesium's local ellipsoid terrain and tile imagery in place of remote Ion assets, and gives each terrain request a release control.

Use `presentation-capture` to hold a real Electron thumbnail bitmap after capture. Close the editor while delivery is held, then release it and verify that thumbnail state stays unchanged. Web uses actual thumbnail frames, so its close check observes the pending image request through `presentation-assets`.

Use `presentation-paint-gate` to exercise the Electron thumbnail paint deadline. The fixture queues a real Chromium frame in a disposable preview and holds callback delivery until the application cancels the request.

Use `latex-worker-lifetime` to observe when the browser dispatches a document to the TeX worker and terminates it. It can hold a real workspace read or make the worker script unavailable at the loopback server for one action. The browser runs the real compiler and publishes its output through the regular workspace service after the asset is restored.

Use `pdf-worker` to withhold one request to the real PDF.js worker during an asset change or close. The LaTeX Editor and Presentation Viewer share the fixture. It reports explicit worker termination through the Chromium test connection, including when the renderer is closing.

Use `window-rasterization` to hold a real canvas produced by the browser’s window-to-PDF path. The scenario can verify that workspace writes complete during capture and that closing the window discards the delayed canvas before it reaches the PDF encoder.

Use `directory-read-gate` to hold a specific file-browser read while navigating or collapsing a branch. When released, the request runs through the real backend and delivers its actual listing or filesystem error.

Use `console-output-observation` to count the Command Window's automatic scrolling, search updates and inserted elements. Submit the output-producing code through the Command Window and inspect the rendered rows and search controls. The observer calls the real methods and restores them during cleanup.

Use `console-reply-gate` to hold an actual preview, property or paused debugger reply at the renderer boundary. A scenario can change the scope or clear the output before delivering the original result.

Use `retired-evaluation-gate` in the Web Editor reset scenario to hold delivery of a real evaluation reply. Reset the sandbox through the Editor and release the old reply while the replacement workspace is busy.

Use `browser-evaluation-observation` to capture real Web worker replies and workspace notifications. It can replay a previous reply on the same worker while a new Command Window evaluation is pending.

Use `child-message-gate` to delay a real child worker message that carries a `MessagePort`. This lets the workspace terminate the child before delivery and observe the peer port closing when the sandbox rejects the stale message.

Use `child-port-transport-fault` to hold a real port transfer from the workspace to a child worker and make Chromium reject a second transfer during cloning. The scenario can verify peer port closure both when cloning fails and when the held transfer reaches the retired destination.

Use `editor-lint-config` to make the real ESLint engine reject an invalid rule setting in the visible Editor. The fixture restores the original settings so the scenario can verify that editing clears the error.

Use `console-frame-gate` to hold the real Command Window's history and tail-scroll callbacks. The fixture lets a scenario inspect the scroll anchor, release callbacks after Clear, and check that reloading the visible renderer cancels pending work and detaches the old scroll listener.

Use `editor-storage-write-fault` to seed one legacy Editor setting and reject its migration at the native IPC or browser storage boundary. Release the fault and open a new document to verify that the Editor can read and migrate the original value.

Use `web-workspace-file-observation` for checks of Web worker snapshots and file-tree refreshes. It observes real filesystem operations and can reject a single named destination to exercise write failure recovery.

Combine `browser-file-input-fallback` with `file-input-sources` to test file and folder selection through Chromium's real inputs when native browser pickers are unavailable.

Use `file-input-sources.withReadGate` to hold one real browser `File.arrayBuffer()` call by its relative folder path or filename. The file reaches the controller through the actual file input. The fixture releases the read and restores the renderer API after the scenario action.

Use `withFileReadGate` with `after_read: true` when testing a captured storage read against a later workspace mutation. Use the Web `file-picker` commands `hold-io`, `io-state` and `release-io` to exercise cancellation while the selected file handle or directory iterator is delivering its result.

Use `withFileChooserControl` when a scenario must hold several chooser inputs and deliver each selection separately. It retains real Chromium inputs even after their removal from the document and releases the DevTools handles when the scenario ends.

Use `simulate-worker-reply` to hold a reply from the real OpenModelica worker while testing a change of library category or cancellation. Match the worker command and the request fields that identify the operation.

For an isolated Electron workspace crash, `watchSimulateRetirement` records the cancellation sent to the real Simulate Editor and the pending request count after the workspace renderer exits. The test reconnects to the relaunched application to verify that the workspace can run a fresh command.

Use `withSimulateProject` from `fixtures/simulate.js` to open a disposable project through the visible file browser, reopen it for persistence checks, and restore the previous folder. Use `withSimulateEditor` for tests that start from the Simulate menu.

Use `withSimulateAnimation` to inspect the visible playback controls and close the figure afterward.

Use `simulate-project-picker` to hold a selection at the system picker boundary. Use `simulate-request-observation` to check the host's actual cancellation acknowledgement and final response, including when a workspace expression is pending before compilation. Its cancellation probe can verify that the host rejects unrelated request IDs and, in Electron, a request sent from the Main window instead of the sandbox.

Use `simulate-animation-request` to wait until an Electron animation request reaches the workspace. Releasing the hold starts the real renderer and lets the command finish normally.

Use `native-simulate-queued-clear` to clear the real Electron workspace after it receives an animation request and before it starts the scene. The fixture reports whether the request was registered before clear and whether it settled afterward.

Use `native-simulate-animation-timeout` to expire one real Electron animation deadline and verify which request ID the host cancels while another animation proceeds.

Use `native-auxiliary-readiness` to withhold one document-ready listener from a real Electron window and observe whether its readiness poll completes.

Use `native-spreadsheet-pipe` to hold writes on a real Excel COM command pipe or delay delivery of a retired host's exit. The real stream and host process still determine the responses.

Use `simulate-scene-delivery` to pause after the real scene loads and before the animation creates its figure. The fixture counts requests and can release the scene or report a deliberate delivery failure. Its plot option keeps animation setup waiting after the underlying plot renders, so a scenario can close the real figure and check scene disposal.

The same fixture can retain an export snapshot, playback callback or relayout listener count from a live figure. Use these observations to check cleanup after closure or document unload. Its camera controls start with a real pointer press and deliver multiple DOM pointer moves in one browser task. A scenario can also deliver a capture-loss event at that boundary before moving the pointer again.

Use `simulate-value-delivery` to delay the Web compiler's real value module. The fixture lets the Command Window interrupt option conversion or binding resolution before the module reaches the waiting operation.

Use `arduino-language-peer` to exercise the native Arduino Editor with a separate process that answers language-server requests over stdio. The fixture supplies the executable, sketch and responses. The Editor still discovers the project, launches the process, exchanges messages and closes the connection.

Use `arduino-tool-discovery` when a test needs the same Editor to observe the tools becoming available after its first attempt. The fixture starts with empty tool paths and exposes `installTools()` to populate the test profile. On Windows it puts the server in the Arduino IDE resource directory and keeps the CLI and clangd on the isolated PATH.

Use `native-breakpoint-binding` to hold the acknowledgement of a real Chromium breakpoint for a test-owned Editor file. The fixture can repeat the same source registration while the first is pending and report how many native bindings Chromium accepted.

Use `native-command-completion` to capture an actual Command Window completion and replay it through Electron IPC while another command is active. Both commands still run in the normal workspace.

Use `native-mcp-publication` to exercise the real Settings connection while a test-owned directory blocks descriptor publication. The fixture releases the obstruction after two failed renames or stops the real bridge at the selected startup boundary. Its report includes listener reuse and descriptor cleanup without returning credentials.

Use `figure-renderer-calls` to observe managed-window readiness, Plotly rendering, and export through their real documents. The fixture can hold a result after the renderer processes it so the scenario can exercise failure or window closure during delivery.

Use `figure-save-write` to hold a real browser writer after it opens. The fixture can reject the write while the figure is open or release it after cancellation. A fallback download is saved to an isolated temporary folder so the runner can verify the bytes Chromium wrote.

Use `withAssetRequestGate` to hold one exact library request during a visible Web scenario. The browser proceeds with its normal request after release.

Use `withDocumentRequestGate` to pause a real navigation through Chromium while a scenario closes the loading window. It releases interception after the scenario.

Use `figure-renderer-calls.observeClose` when cleanup state must be sampled in the renderer before its window disappears. It runs the application's close hook and records the resulting state. Electron holds the hook briefly so the scenario also checks that native window destruction waits for renderer cleanup.

Shared plot-renderer scenarios can compare real PNG and SVG exports with the tester's pixel comparator. It checks average, per-pixel, and local block differences using each scenario's thresholds.

Use `gamepad-hardware` to publish controller samples and dispatch Chromium connection events on either backend. JSLAB's polling, callback delivery, workspace refresh, and cleanup still run through the actual application.

Use `bluetooth-hardware` for controlled BLE peripherals. The fixture supplies GATT data and device events at the browser hardware boundary. On Electron it delivers successive chooser updates and WinRT advertisement output, and exposes the selections and remaining chooser listeners after discovery or cancellation.

Use `update-endpoint` for update checks. It sends release and tag requests through the runtime's real fetch implementation to a local HTTP server, where the scenario can observe pending requests and disconnections.

Use `assistant-endpoint` for Assistant requests that need controlled provider replies or cancellation. It keeps the application's real fetch and tool handling and directs the provider requests to loopback. Use `withAssistant` to open the Assistant and enter a synthetic credential in the isolated test profile.

Use `assistant-confirmation` to accept or cancel an Assistant edit. It answers Chromium's real confirmation dialog on Web and supplies the selected response at Electron's operating-system dialog boundary. The application applies the decision to the real Editor selection.

The Electron confirmation fixture can run a scenario callback while the decision is pending. Use it to reload the real Editor before releasing an approval and verify that the approval cannot edit the new document.

Use `native-assistant-context` to hold a context snapshot after the real Editor returns it. Reloading the Editor can then verify that the Assistant finishes with no stale snapshot while the original reply is still held.

Use `reply(body, status)` on that fixture to exercise a provider error. Use `expectCredential` to check whether the provider receives the expected test credential. The fixture records only whether the header matches.

Use `external-link` for links that would otherwise leave the test profile. It records the selected URL at the native shell or browser popup boundary. Call `expect(urls)` before clicking existing links to record those destinations.

Use `examples-assets` to hold the browser's real examples manifest until a scenario releases it.

Use `workspace-clipboard` to exercise the workspace copy command with a private clipboard. Both backends let the scenario release or deny a write at the system clipboard boundary.

Use `isolated-clipboard` for Editor cut, copy and paste. The fixture sets up a private clipboard at Electron's main-process clipboard API or at `navigator.clipboard` in Web. The Editor runs its normal clipboard commands against that boundary.

Each backend launch prints the paths to its scenario report and `runtime.log`, `runtime.stdout.log`, `runtime.stderr.log` and `command-window.jsonl` in a fresh directory under `temp/gui-test-logs/`. The scenario report records test names, outcomes, skips, failures and the resume point. Web also writes `handler-coverage.json` beside it. Resuming preserves the earlier files. Review the transcripts alongside the reports. They include submitted commands, regular output, warnings, and errors. A passing summary can contain warnings and deliberately exercised errors.

The runner checks error-styled messages and every line of ordinary output for diagnostics such as `TypeError:`, `FATAL:`, or `Unhandled rejection`. Declare deliberate messages with `expected_command_errors`. Submitted command echoes stay in the transcript.

The runner also checks subprocess stdout and stderr through shutdown, including Electron renderer crashes logged as `[CODE-1]` and a final diagnostic printed without a newline. Declare deliberate subprocess messages and renderer crashes with `expected_runtime_errors`. An uncaught renderer exception fails the run, including exceptions reported during startup, between scenarios, or while the application is closing.

The DevTools driver keeps active frame contexts and a bounded history of events used by the scenarios. Coverage records each handler once per page. The runtime and Command Window transcripts are written independently of that history.

If a scenario fails while a command is still running, the tester interrupts it through the Command Window before cleaning up the scenario.

Use `captureCommandOutput` to assert on text emitted by a Command Window action. It captures the same entries that go into the transcript and works when the Command Window has trimmed older rows from the screen.

Use `withManagedWindow` to click and inspect the controls in a sandbox-created window. Create and close the window through Command Window commands. Supply its window ID and a unique document title so the tester can locate the correct native window or Web frame.

Use `withSystemTerminal` for scenarios that need their own native PTY. It opens the Terminal through the Command Window, waits for the shell to start, and closes the window during cleanup.

Use `withPointerDrag` to test splitters and other controls at several positions during one drag. Its move function takes offsets from the initial press point. The tester releases the button after the callback finishes, including when an assertion throws. Use `hover` to check the control's behavior after release.

Use `selectOption` for native select controls that rebuild their property rows after a change. The tester waits for each keyboard step and refocuses the current control before moving again.

Use `swipeTouch` to test touch navigation with Chromium input events. The offsets are in CSS pixels. Use `{ cancel: true }` to exercise the control's cancellation behavior.

Use `advanceVirtualTime` in an isolated browser tab to exercise timer-driven behavior without waiting for wall time. Chromium pauses the virtual clock when the supplied budget ends.

Use `interruptAtOutput` when a scenario needs to stop a command after it reaches a specific checkpoint. The tester waits for the checkpoint in the visible Command Window, presses Ctrl+C, and waits for the evaluation to finish before the next command.

Set `detached: true` on a `command-window` test or `runWorkspaceTest` when assertions need an idle workspace, such as when checking an interruption or the evaluator lifecycle. The tester submits the scenario through the Command Window, starts it after the submission finishes, and waits for its assertion result in the transcript.

Use `withWorkspaceGarbageCollector` when a scenario depends on the collection of an unreachable workspace value. Start the workspace scenario, wait for its Command Window checkpoint, then invoke the supplied collector through Chromium.

Use `runtime-startup` to observe runtime publication during the production worker bootstrap. The fixture isolates each worker and can supply an empty submodule catalog before construction.

Use `native-sandbox-wasm-gate` to hold workspace publication after the Electron sandbox initializes its real WASM factories. Submit commands through the visible Command Window while the gate is held, then release the gate and check the replayed output. The malformed-binary option makes the real loader reject invalid WASM so a scenario can check the startup message and recovery.
