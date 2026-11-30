"""Resolve merge conflicts by keeping both sides (ours, then theirs), for the given files."""
import re
import sys

for p in sys.argv[1:]:
    s = open(p, encoding='utf8').read()
    n = len(re.findall(r'^<<<<<<< ', s, flags=re.M))
    s = re.sub(r'^<<<<<<< [^\n]*\n(.*?)^(?:\|\|\|\|\|\|\| [^\n]*\n.*?)?^=======\n(.*?)^>>>>>>> [^\n]*\n',
               lambda m: m.group(1) + m.group(2), s, flags=re.S | re.M)
    open(p, 'w', encoding='utf8', newline='\n').write(s)
    print(p, n, 'hunks')
