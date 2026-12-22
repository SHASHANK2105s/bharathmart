"""
Generate PWA App Icons for Technopac CRM
Creates:
- public/img/icons/icon-192.png (192x192)
- public/img/icons/icon-512.png (512x512)
- public/img/icons/apple-touch-icon.png (180x180)
- public/img/icons/icon-maskable.png (512x512 with 10% safe zone padding)
"""

import os
from PIL import Image, ImageOps

ICONS_DIR = os.path.join(os.path.dirname(__file__), '..', 'public', 'img', 'icons')
os.makedirs(ICONS_DIR, exist_ok=True)

LOGO_PATH = os.path.join(os.path.dirname(__file__), '..', 'public', 'img', 'technopac_logo.png')
logo = Image.open(LOGO_PATH).convert('RGBA')

BG_COLOR = (15, 27, 45, 255) # #0F1B2D (Corporate Navy)

def create_square_icon(size, padding_ratio=0.15, filename='icon.png'):
    canvas = Image.new('RGBA', (size, size), BG_COLOR)
    
    # Calculate target dimensions for the logo maintaining aspect ratio
    max_w = int(size * (1 - 2 * padding_ratio))
    max_h = int(size * (1 - 2 * padding_ratio))
    
    logo_copy = logo.copy()
    logo_copy.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    
    # Center the logo on the canvas
    offset_x = (size - logo_copy.width) // 2
    offset_y = (size - logo_copy.height) // 2
    
    canvas.paste(logo_copy, (offset_x, offset_y), mask=logo_copy if logo_copy.mode == 'RGBA' else None)
    
    out_path = os.path.join(ICONS_DIR, filename)
    canvas.save(out_path, format='PNG', optimize=True)
    print(f'Generated: {out_path} ({size}x{size})')

create_square_icon(192, padding_ratio=0.12, filename='icon-192.png')
create_square_icon(512, padding_ratio=0.12, filename='icon-512.png')
create_square_icon(180, padding_ratio=0.12, filename='apple-touch-icon.png')
# Maskable icon requires 20% safe zone padding for circular/squircle cuts by OS launchers
create_square_icon(512, padding_ratio=0.20, filename='icon-maskable.png')

print('All PWA icons generated successfully.')

