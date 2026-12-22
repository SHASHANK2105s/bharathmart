with open('public/index.html', 'r', encoding='utf-8') as f:
    text = f.read()

pos = text.find('class="sidebar"')
if pos == -1:
    pos = text.find("sidebar")
with open('scratch/sidebar.html', 'w', encoding='utf-8') as f_out:
    f_out.write(text[pos:pos+8000])

print("Wrote scratch/sidebar.html")
