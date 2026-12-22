with open('public/index.html', 'r', encoding='utf-8') as f:
    full = f.read()

pos = full.find('Lunch Break')
with open('scratch/header_right.html', 'w', encoding='utf-8') as f_out:
    f_out.write(full[pos:pos+2500])

print("Wrote scratch/header_right.html")
