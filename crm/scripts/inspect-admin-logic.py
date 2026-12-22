with open('public/js/app.js', 'r', encoding='utf-8') as f:
    text = f.read()

import re

matches = [m.start() for m in re.finditer(r'currentUser\.role === \'admin\'|user\.role === \'admin\'|isAdmin', text)]
print(f"Found {len(matches)} occurrences")
for pos in matches[:5]:
    print("--- CHUNK ---")
    print(text[pos-100:pos+300])
