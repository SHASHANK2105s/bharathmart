with open('public/index.html', 'r', encoding='utf-8') as f:
    text = f.read()

pos = text.find('id="view-admintower"')
end = text.find('id="view-enquiries"')
with open('scratch/admintower.html', 'w', encoding='utf-8') as f_out:
    f_out.write(text[pos:end])

pos2 = text.find('id="modalTowerExceptions"')
end2 = text.find('id="modalTowerApprovalDetail"')
if end2 == -1:
    end2 = text.find('id="modalBranchReassign"')
with open('scratch/exceptions_modal.html', 'w', encoding='utf-8') as f_out:
    f_out.write(text[pos2:pos2+10000])

print("Wrote scratch/admintower.html and scratch/exceptions_modal.html")
