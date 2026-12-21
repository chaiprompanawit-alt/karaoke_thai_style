# วาดไอคอนไมโครโฟนเป็น karaoke.ico (ต้องมี Pillow)
import sys
from PIL import Image, ImageDraw
S = 1024
im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle((24, 24, S - 24, S - 24), 210, fill=(200, 16, 46, 255))
layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
m = ImageDraw.Draw(layer)
m.polygon([(432, 470), (592, 470), (556, 880), (468, 880)], fill=(23, 26, 34, 255))
m.rounded_rectangle((462, 850, 562, 905), 26, fill=(23, 26, 34, 255))
m.ellipse((342, 130, 682, 470), fill=(242, 243, 245, 255))
m.rounded_rectangle((330, 400, 694, 486), 40, fill=(255, 200, 87, 255))
for x, r in ((427, 125), (512, 160), (597, 125)):
    m.line((x, 300 - r, x, 300 + r), fill=(154, 161, 173, 255), width=16)
for y, r in ((215, 125), (300, 160)):
    m.line((512 - r, y, 512 + r, y), fill=(154, 161, 173, 255), width=16)
im.alpha_composite(layer.rotate(-32, resample=Image.BICUBIC, center=(512, 512)))
im.save(sys.argv[1], sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
