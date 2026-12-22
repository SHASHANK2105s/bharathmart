with open('public/index.html', 'r', encoding='utf-8') as f:
    text = f.read()

pos = text.find('<nav class="nav"')
if pos == -1:
    pos = text.find('class="nav"')
if pos == -1:
    pos = text.find('<aside')
if pos == -1:
    pos = text.find('class="app-nav"')
if pos == -1:
    pos = text.find('<nav')

with open('scratch/main_nav.html', 'w', encoding='utf-8') as f_out:
    f_out.write(text[pos:pos+4000])

print("Wrote scratch/main_nav.html, pos =", pos)
