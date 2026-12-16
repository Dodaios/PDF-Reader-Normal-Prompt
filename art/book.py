"""Build the example publication from original prose and procedural scenery."""
import io
from pathlib import Path
from fontTools.ttLib import TTFont
from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as ReportFont
from reportlab.lib.colors import HexColor

W, H = 504, 672
INK, ORANGE = "#1c1c19", "#e55329"
fonts = Path("tmp/node_modules/@fontsource")
for name, family, weight, style in [
    ("Book", "newsreader", 400, "normal"),
    ("Italic", "newsreader", 400, "italic"),
    ("Label", "geist", 500, "normal"),
    ("Bold", "geist", 700, "normal"),
]:
    font = TTFont(fonts / family / "files" / f"{family}-latin-{weight}-{style}.woff2")
    font.flavor = None
    data = io.BytesIO()
    font.save(data)
    data.seek(0)
    pdfmetrics.registerFont(ReportFont(name, data))
for i in [0,1]:
    Image.open(f"tmp/range{i}.ppm").save(f"tmp/range{i}.jpg", quality=94, subsampling=0)

chapters = [
    ("Learning to listen",
     "Silence is a way of paying attention. On the first morning in the valley I went looking for it and found the sound of water instead. A thin stream ran behind the cabin. For the first few minutes it seemed to be making the only sound in the world.",
     "Then I noticed the small things inside the rush of water. A bright tap against a stone came and went. A low note held steady under it. A leaf turned against the wooden step beside me. The longer I sat, the less empty the morning became.",
     "Begin with one sound and follow it until it changes. When the mind starts looking for a name or an explanation, return to its texture. Is the edge of the sound sharp or soft? Does it arrive all at once, or does it gather slowly?",
     "Stay in one place for five minutes. Write down the first sound you notice and the last sound you notice."),
    ("The distance of sound",
     "Distance gives a landscape its depth. The wind moves through the pines above the path, a gate closes across the meadow, and somewhere far below a train rounds a bend. Closing my eyes, I can still place each of them on a map.",
     "A sound map records the position of a listener and the sounds around them. Draw a small circle in the middle of a blank page to mark your place. Add nearby sounds close to the circle and distant sounds near the edge of the page.",
     "My first map looked curiously lopsided. I had drawn the entire river on the left and left the right side blank. Turning around, I heard a fine thread of birdsong in the trees. The map had caught a habit of my attention.",
     "Draw a sound map, then turn around and listen again. Mark any sounds that escaped you the first time."),
    ("A room of quiet",
     "The cabin has a small room with a wooden floor and a single window. When rain comes, the room fills with the soft rattle of drops on glass. A heavy curtain draws the sound closer. Opening the window carries it out into the trees.",
     "Rooms have voices. A bare staircase gives a footstep a long, bright tail. A crowded shelf of books breaks that same sound into a brief, uneven flutter. We hear the things around a sound as surely as we hear the thing that made it.",
     "I began to keep a list of the quiet places I could reach on foot. The library made the list, as did a bench behind the bakery. I liked the bench best at dawn, when the only company was the slow turning of a mixer through the wall.",
     "Listen to the same sound from two different rooms. Describe what each room adds and what it takes away."),
    ("Between two notes",
     "A pause gives a listener time to remember the sound that came before it. This is easiest to hear in music. A note hangs in the air, fades, and leaves a place for the next one. Even a familiar melody can surprise us if the pause lasts a little longer.",
     "On the ridge at dusk a bird repeated a phrase of three notes. At first I followed the notes. Then I began to wait for the gap between them. The gap grew until the song was over and I was listening to the ridge itself.",
     "There is a similar pause in conversation. When I leave a little room after a friend finishes a thought, sometimes a second thought emerges. It is often the one I remember on the walk home.",
     "Read a short passage aloud twice. The second time, take a full breath at every period and notice how the meaning shifts."),
    ("Returning to the city",
     "Back in the city, the crossing outside my apartment felt impossibly loud. On the third day I took my notebook to the corner. I drew the circle in the center of the page and waited, just as I had by the river.",
     "The traffic came in waves. Between them were the dry clicks of a bicycle wheel, the scrape of a chair on the pavement, and someone practicing scales behind an open window. I could follow the piano for half a block.",
     "Listening in a city means choosing where to rest your attention. A familiar street offers a different composition every hour. Returning to the same spot makes small changes easier to hear.",
     "Visit one corner in the morning and again in the evening. Make a list of the sounds that belong to only one visit."),
    ("A listening practice",
     "A daily listening practice needs only a few minutes, a place to sit, and something to write on. Start near home so it is easy to return. A kitchen table or a doorstep will do.",
     "For the first minute, listen for the nearest sound. For the second, reach for the farthest one you can hear. Spend the last minute letting both sounds share your attention. Write a single sentence about what changed.",
     "After a week, read your sentences together. Look for an unexpected detail or a sound you have learned to recognize. The most useful entry in my notebook is still the shortest one. Today I heard the river before I opened my eyes.",
     "Keep seven entries in a listening journal. Let the final entry be a question you want to carry into the next week."),
]
c = canvas.Canvas("public/the-shape-of-silence.pdf", pagesize=(W, H), invariant=1, pageCompression=1)
c.setTitle("The Shape of Silence")
c.setAuthor("Folio")
c.setSubject("A field guide to listening")

def label(x, y, string, size=9, family="Label", color=INK, spacing=0):
    c.setFillColor(HexColor(color))
    t = c.beginText(x, H-y)
    t.setFont(family, size)
    t.setCharSpace(spacing)
    t.textOut(string)
    t.setCharSpace(0)
    c.drawText(t)

def rule(y):
    c.setStrokeColor(HexColor("#b7b5ac"))
    c.setLineWidth(0.55)
    c.line(42,H-y,W-42,H-y)

def start(title, n):
    c.bookmarkPage(str(n))
    c.addOutlineEntry(title, str(n))
    if n > 1:
        c.setFillColor(HexColor("#fcfbf7"))
        c.rect(0,0,W,H,fill=1,stroke=0)
        label(42,43,"THE SHAPE OF SILENCE",8,"Bold",spacing=1.5)
        label(402,43,"FIELD NOTES",8,spacing=1)
        rule(58)
        label(42,637,"A field guide to listening",10,"Italic")
        label(449,637,f"{n:02}",10)

def paragraph(text, y, x=42, width=420, size=14, line=19):
    buf = ""
    for word in text.split()+[""]:
        nxt=(buf+" "+word).strip()
        if not word or pdfmetrics.stringWidth(nxt,"Book",size)>width:
            label(x,y,buf,size,"Book")
            y += line
            buf = word
        else:
            buf = nxt
    return y+10

def picture(x,y,w,h,top=310):
    c.saveState()
    path = c.beginPath()
    path.rect(x,H-y-h,w,h)
    c.clipPath(path,stroke=0)
    c.drawImage("tmp/range1.jpg",x,H-y-(H-top)*w/W,w,H*w/W)
    c.restoreState()

start("Cover",1)
c.drawImage("tmp/range0.jpg",0,0,W,H)
c.setStrokeColor(HexColor(INK))
c.setLineWidth(1.45)
for i in range(4):
    c.bezier(42, H-45+i*3, 50, H-48+i*3, 53,H-35+i*3, 62,H-38+i*3)
label(71,42,"FIELD NOTES",8.5,"Bold",spacing=1.8)
label(399,42,"VOL.   01",8.5,"Label",spacing=2)
label(39,131,"The Shape",78,"Book",spacing=-3.3)
label(39,205,"of",78,"Italic",spacing=-3.3)
label(113,205,"Silence",78,"Book",spacing=-3.3)
label(44,245,"A field guide to listening",14,"Label",spacing=0.1)
c.showPage()
start("Contents",2)
label(40,134,"Contents",54,"Book",spacing=-2)
for i, section in enumerate(chapters):
    y = 191+i*46
    label(43,y,f"{i+1:02}",11,"Label",ORANGE)
    label(88,y,section[0],20,"Book")
    label(445,y,f"{i+3:02}",11)
    c.linkAbsolute(section[0],str(i+3),(42,H-y-5,462,H-y+20),thickness=0)
    rule(y+14)
picture(42,461,420,135,270)
c.showPage()
for i, (title, first, second, third, exercise) in enumerate(chapters):
    start(title,i+3)
    label(42,100,f"CHAPTER   0{i+1}",9,"Bold",ORANGE,1.3)
    label(40,154,title,41 if len(title)>19 else 46,"Book",spacing=-1.4)
    if i%2==0:
        picture(42,178,420,101,255+i*21)
        y = 310
    else:
        y = 208
    for p in (first,second,third):
        y = paragraph(p,y,size=13.2 if i%2==0 else 15.5,line=17 if i%2==0 else 21)
    assert y <= 554, (i,y)
    rule(549)
    label(42,573,"PRACTICE",8,"Bold",ORANGE,1.3)
    paragraph(exercise,573,125,337,12.5,15)
    c.showPage()
c.save()
