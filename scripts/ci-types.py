#!/usr/bin/env python3
"""Has the engine lay .claude-plugin/types, which tsc needs, on a machine with
no session: CI. The engine writes them when an interactive session loads the
mod, so this opens one in a pseudo-terminal, under a throwaway HOME and logged
out, and closes it once they are there. No login, no model call."""
import json
import os
import pty
import select
import shutil
import signal
import sys
import tempfile
import time

LIMIT_S = 60
repo = os.path.realpath(os.path.join(os.path.dirname(__file__), '..'))
types = os.path.join(repo, '.claude-plugin', 'types')
wanted = [os.path.join(types, 'tsconfig.json')] + [
    os.path.join(types, d, 'index.d.ts') for d in ('claude-code', 'claude-code-tools', 'claude-code-mcp')
]


def laid() -> bool:
    return all(os.path.isfile(p) for p in wanted) and os.path.isfile(os.path.join(repo, 'tsconfig.json'))


home = tempfile.mkdtemp(prefix='glass-types-')
with open(os.path.join(home, '.claude.json'), 'w') as f:
    json.dump({'hasCompletedOnboarding': True, 'theme': 'dark', 'projects': {repo: {'hasTrustDialogAccepted': True}}}, f)

pid, fd = pty.fork()
if pid == 0:
    os.chdir(repo)
    keep = {'PATH': os.environ['PATH'], 'HOME': home, 'TERM': 'xterm-256color', 'DISABLE_TELEMETRY': '1'}
    os.execvpe('claude', ['claude', '--plugin-dir', repo], keep)

seen = b''
end = time.time() + LIMIT_S
while time.time() < end and not laid():
    if select.select([fd], [], [], 0.5)[0]:
        try:
            seen += os.read(fd, 65536)
        except OSError:  # the session ended
            break
time.sleep(1)  # the last file may still be going to disk
ok = laid()
try:
    os.kill(pid, signal.SIGKILL)
except ProcessLookupError:
    pass
os.waitpid(pid, 0)
shutil.rmtree(home, ignore_errors=True)
if not ok:
    sys.stderr.write('the engine laid no types; its last output:\n' + seen[-2000:].decode(errors='replace') + '\n')
    sys.exit(1)
print('types laid in .claude-plugin/types')
