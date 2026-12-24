TWOLOCKS PRACTICE APP (Windows, portable)
==========================================
Not audited. Research software. Practice money only.

Start: double-click "Start Twolocks.cmd". A window opens, then your browser shows the practice page.
The practice page runs the wallet contract inside the browser tab by default. To use the local fork
instead, open "Details for the technical" on that page and choose "Use the local fork instead".
Stop:  close that window, or press Ctrl+C in it.

What it runs, all on this computer:
  runtime\anvil.exe  a local copy of Robinhood Chain (a "fork" made from a public RPC). If no public RPC
                     answers, a blank local test chain instead. Nothing is ever sent to the live chain.
  runtime\node.exe   the Node.js runtime that runs the Twolocks server on 127.0.0.1 (port 5730, or the
                     next free one).
Nothing is installed. Delete the folder to remove it. Practice data stays in app\data.

This file is NOT code-signed. Windows SmartScreen will probably say "Windows protected your PC".
Click "More info", then "Run anyway" - but only after checking that the SHA-256 of the zip you downloaded
matches the one shown on the Download page:
  PowerShell:  Get-FileHash .\twolocks-practice-windows.zip -Algorithm SHA256

The practice page makes fresh keys in your browser. It never asks for a seed phrase or a private key you
already have, and you should never type one into it.

Licences: Twolocks is MIT (LICENSE.txt). Node.js and Foundry's anvil are included unchanged; their licences
are in the licences folder.
