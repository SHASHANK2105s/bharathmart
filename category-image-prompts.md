# BharathMart Category Image Prompts

These tiles render small (4:3, ~400×300, `object-cover`, rounded corners) on a
white/glass card — see `IndustryCategoryRow.tsx`. Right now every category
pulls a *different random Unsplash photo* (real photography, inconsistent
lighting/angle/background), which is why the grid looks mismatched. The fix
is generating all 38 with the **same style formula**, only the subject
changes — that consistency is what will make it look like one designed set
instead of a stock-photo grab-bag.

## Master style (append to every prompt below)

> Minimalist flat-lay product photography, single clean subject centered in
> frame, soft studio lighting, subtle shadow, solid pastel background color
> (unique per category but same saturation/brightness family), no text, no
> logos, no watermarks, no people, 4:3 aspect ratio, high detail, commercial
> e-commerce catalog style, slightly desaturated warm color grade.

You can generate these as one batch by taking each subject line below and
appending the master style block. Keep the pastel background hue different
per category (I've suggested one each) so the grid reads as organized-by-color
at a glance, the way IndiaMART/Amazon category grids do.

## Prompts — 38 top-level categories

1. **Industrial Machinery** (`machinery`) — "A single large industrial gear/cog assembly in brushed steel" · pastel slate blue background
2. **Electronics & Electricals** (`electronics`) — "A coiled electrical cable with a circuit board and an LED bulb arranged together" · pastel teal background
3. **Textiles, Yarn & Fabrics** (`textiles`) — "Folded stacks of colorful cotton fabric rolls" · pastel rose background
4. **Apparel & Fashion** (`apparel`) — "A single folded shirt on a wooden hanger" · pastel lavender background
5. **Construction & Real Estate** (`construction`) — "A trowel, a small stack of red bricks, and a hard hat" · pastel terracotta background
6. **Chemicals & Dyes** (`chemicals`) — "Glass laboratory flasks filled with vividly colored liquid" · pastel violet background
7. **Packaging Material & Machines** (`packaging`) — "A stack of corrugated cardboard boxes with one roll of packing tape" · pastel amber background
8. **Ayurvedic & Herbal Products** (`ayurvedic`) — "A wooden bowl of dried herbs beside a small amber glass dropper bottle" · pastel sage green background
9. **Home Furnishing & Furniture** (`home-furnishing`) — "A single upholstered armchair with a folded throw blanket" · pastel clay background
10. **Health & Beauty** (`health-beauty`) — "A minimalist skincare bottle beside a makeup brush" · pastel blush pink background
11. **Books, Stationery & Publications** (`stationery`) — "A stack of hardcover books with a fountain pen resting on top" · pastel cream background
12. **Kitchen Containers, Utensils & Cookware** (`kitchenware`) — "A stainless steel cooking pot with a wooden spoon resting across it" · pastel mint background
13. **Security Devices & Systems** (`security`) — "A dome CCTV camera and a keypad lock" · pastel graphite background
14. **Computers, Software & IT** (`computers-it`) — "An open laptop with a network router beside it" · pastel sky blue background
15. **Bags, Belts & Wallets** (`bags`) — "A leather satchel bag with a folded leather belt" · pastel tan background
16. **Sports Goods, Games & Toys** (`sports-toys`) — "A basketball and a set of dumbbells" · pastel orange background
17. **Mechanical Parts & Spares** (`mechanical-parts`) — "A pile of metal bearings and hex bolts" · pastel steel gray background
18. **Automobiles, Spare Parts & Accessories** (`automobiles`) — "A car alloy wheel with a tire" · pastel charcoal-blue background
19. **Food Products, Grains & Bakery** (`food-products`) — "A woven basket of assorted grains and spices" · pastel wheat background
20. **Agriculture Products & Equipment** (`agriculture`) — "A small hand tractor model beside a basket of fresh vegetables" · pastel olive green background
21. **Medical, Pharma & Surgical** (`medical`) — "A stethoscope coiled beside a blister pack of tablets" · pastel clinical white-blue background
22. **Gifts & Crafts** (`gifts-crafts`) — "A wrapped gift box with a ribbon bow" · pastel coral background
23. **Jewelry & Watches** (`jewelry`) — "A gold necklace draped beside a wristwatch" · pastel champagne background
24. **Scientific & Laboratory Instruments** (`lab-instruments`) — "A microscope beside a graduated glass beaker" · pastel cool gray background
25. **Financial & Legal Services** (`financial-legal-services`) — "A fountain pen resting on a stack of documents with a calculator" · pastel navy background
26. **Architecture & Interiors** (`architecture-interiors`) — "A rolled architectural blueprint with a drafting compass" · pastel warm beige background
27. **Handicrafts & Decoratives** (`handicrafts-decoratives`) — "A hand-carved wooden decorative bowl with a woven basket" · pastel earthy brown background
28. **Metals, Alloys & Raw Materials** (`metals-raw-materials`) — "Stacked metal sheets and a coil of wire" · pastel silver-gray background
29. **Plastic & Rubber Products** (`plastic-rubber`) — "A stack of colorful plastic containers with lids" · pastel aqua background
30. **Paper & Paper Products** (`paper-products`) — "A ream of paper with a roll of kraft paper beside it" · pastel ivory background
31. **Leather & Leather Goods** (`leather-goods`) — "A folded piece of tanned leather with a leather wallet" · pastel cognac brown background
32. **Furniture & Furnishings** (`furniture`) — "A single wooden dining chair" · pastel walnut beige background
33. **Renewable Energy & Solar** (`renewable-energy`) — "A single solar panel tile at an angle" · pastel sunlit yellow background
34. **Telecom & Networking Equipment** (`telecom-equipment`) — "A network switch with an ethernet cable coiled beside it" · pastel cobalt background
35. **Pet Supplies & Veterinary** (`pet-supplies`) — "A dog collar and leash beside a pet food bowl" · pastel peach background
36. **Musical Instruments & Equipment** (`musical-instruments`) — "An acoustic guitar leaning beside a pair of headphones" · pastel plum background
37. **Baby & Kids Products** (`baby-kids-products`) — "A stuffed teddy bear beside a baby feeding bottle" · pastel powder blue background
38. **Water Treatment & Environment** (`water-treatment`) — "A water droplet-shaped RO filter cartridge beside a glass of clear water" · pastel aqua-teal background

## What to send back

Once generated, send the images with filenames matching the slugs above
(e.g. `machinery.png`, `electronics.png`, …) — that's the fastest way for me
to wire them straight into `seed.ts`'s category-image map without guessing
which image is for which category. 400×300px (or any 4:3 ratio) is ideal
since that's the crop the tile uses.
