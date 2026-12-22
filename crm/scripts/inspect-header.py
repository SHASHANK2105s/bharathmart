with open('public/index.html', 'r', encoding='utf-8') as f:
    text = f.read()

pos = text.find('class="header"')
if pos == -1:
    pos = text.find('<header')
if pos == -1:
    pos = text.find('class="topbar"')

with open('scratch/header.html', 'w', encoding='utf-8') as f_out:
    f_out.write(text[pos:pos+4000])

print("Wrote scratch/header.html, pos =", pos)
