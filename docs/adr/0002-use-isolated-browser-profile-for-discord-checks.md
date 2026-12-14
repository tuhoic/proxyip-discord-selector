# Use an isolated browser profile for Discord checks

Discord app usability is verified through a dedicated local Playwright Chromium profile under the project directory. The tool reuses that profile after the user logs in manually, and it does not read the user's everyday browser cookies, export Discord tokens, or store Discord passwords.
