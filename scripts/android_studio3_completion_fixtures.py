"""Local illustrative fixtures for UI/byte-preservation tests; not model results."""
from PIL import Image, ImageDraw

def synthetic_person(view):
    im = Image.new('RGB', (512,768), '#eeeacc')
    d = ImageDraw.Draw(im)
    skin, shirt, pants = '#bd9476', '#446688', '#606060'
    # Full silhouette, head, arms, legs, shoes. Profile intentionally has one
    # near arm drawn over the trunk and no visible far arm.
    if view == 'left':
        d.ellipse((217,30,306,145), fill=skin)
        d.rectangle((213,150,302,420), fill=shirt)
        d.line((232,177,218,360,220,440), fill=skin, width=28)
        d.ellipse((206,425,233,456), fill=skin)
        d.line((244,418,238,580,231,705), fill=pants, width=46)
        d.line((270,418,278,580,277,705), fill=pants, width=42)
        d.ellipse((195,690,250,734), fill='#292929')
        d.ellipse((248,690,296,734), fill='#292929')
        d.ellipse((223,75,230,84), fill='#272727')
    else:
        d.ellipse((198,30,314,145),fill=skin)
        d.polygon([(174,152),(338,152),(322,415),(190,415)],fill=shirt)
        for x in (155,357):
            d.line((x,178,x-5,334,x,438),fill=skin,width=29)
            d.ellipse((x-16,425,x+16,461),fill=skin)
        for x in (221,291):
            d.line((x,416,x-4,583,x,704),fill=pants,width=55)
            d.ellipse((x-29,690,x+28,734),fill='#292929')
        if view == 'front':
            d.ellipse((222,79,233,89),fill='#262626')
            d.ellipse((278,79,289,89),fill='#262626')
            d.line((240,117,272,117),fill='#76473c',width=4)
    return im

def completion_stress():
    rear = synthetic_person('rear')
    front = synthetic_person('front')
    left = synthetic_person('left')
    crop = rear.crop((0,0,512,576))
    ImageDraw.Draw(crop).rectangle((116,310,192,455),fill='#cccc22')
    mosaic = front.copy()
    d = ImageDraw.Draw(mosaic)
    for y in range(48,144,16):
        for x in range(198,314,16):
            d.rectangle((x,y,min(x+15,314),min(y+15,144)),fill=['#686868','#a0a0a0','#393939'][(x//16+y//16)%3])
    duo=Image.new('RGB',(1024,768)); duo.paste(front,(0,0)); duo.paste(left,(512,0))
    triple=Image.new('RGB',(1536,768)); triple.paste(front,(0,0)); triple.paste(left,(512,0)); triple.paste(rear,(1024,0))
    return crop, mosaic, front, left, rear, duo, triple
