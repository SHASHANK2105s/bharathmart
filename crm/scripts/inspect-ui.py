import re
import os

os.makedirs('scratch', exist_ok=True)

with open('public/index.html', 'r', encoding='utf-8') as f:
    html = f.read()

out_lines = []

def inspect_section(tag_id, name):
    out_lines.append(f"\n==================== {name} ({tag_id}) ====================")
    pos = html.find(f'id="{tag_id}"')
    if pos == -1:
        pos = html.find(f"id='{tag_id}'")
    if pos == -1:
        out_lines.append(f"Not found: {tag_id}")
        return
    chunk = html[pos:pos+25000]
    headings = re.findall(r'<h[1-6][^>]*>(.*?)</h[1-6]>', chunk, re.DOTALL)
    out_lines.append("Headings: " + str([re.sub(r'<[^>]+>', ' ', h).strip() for h in headings[:10]]))
    buttons = re.findall(r'<button[^>]*>(.*?)</button>', chunk, re.DOTALL)
    out_lines.append("Buttons: " + str([re.sub(r'<[^>]+>', ' ', b).strip() for b in buttons[:10]]))
    inputs = re.findall(r'<input[^>]*id=["\']([^"\']+)["\'][^>]*placeholder=["\']([^"\']+)["\']', chunk)
    out_lines.append("Inputs: " + str(inputs[:10]))
    selects = re.findall(r'<select[^>]*id=["\']([^"\']+)["\']', chunk)
    out_lines.append("Selects: " + str(selects[:10]))
    tables = re.findall(r'<table[^>]*id=["\']([^"\']+)["\']', chunk)
    out_lines.append("Tables: " + str(tables[:10]))

inspect_section('view-admintower', 'Control Tower')
inspect_section('modalTowerExceptions', 'Exceptions Modal')
inspect_section('view-enquiries', 'All Enquiries')
inspect_section('view-quotations', 'Quotations')
inspect_section('view-orders', 'Orders')
inspect_section('view-servicecomplaints', 'Service Complaints')
inspect_section('view-amc', 'AMC')
inspect_section('view-attendance', 'Attendance')
inspect_section('view-reports', 'Reports')
inspect_section('view-admin', 'Setup Console')
inspect_section('view-users', 'Users & Roles')
inspect_section('view-alerts', 'Notifications')

with open('scratch/ui-elements.txt', 'w', encoding='utf-8') as f:
    f.write("\n".join(out_lines))

print("Wrote scratch/ui-elements.txt successfully")
