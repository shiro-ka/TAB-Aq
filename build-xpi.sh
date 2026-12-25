#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
rm -f TABaq.xpi
python3 - manifest.json background.js newtab.html palette.css base.css newtab.css newtab.js popup.html popup.css popup.js js icons <<'PY'
import os, sys, zipfile
with zipfile.ZipFile('TABaq.xpi', 'w', zipfile.ZIP_DEFLATED) as z:
    for t in sys.argv[1:]:
        paths = [t] if os.path.isfile(t) else \
            sorted(os.path.join(d, f) for d, _, fs in os.walk(t) for f in fs)
        for p in paths:
            if not p.endswith('.DS_Store'):
                z.write(p)
PY
python3 check-xpi.py TABaq.xpi || { rm -f TABaq.xpi; exit 1; }
echo "built: $PWD/TABaq.xpi"
