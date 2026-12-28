/** One line of text at a time, each shown when it is useful and then gone. */
export class Hints {
  private readonly el = document.getElementById('hint')!;
  private timer = 0;
  private next = 0;
  /** Big news keeps the floor until then. */
  private newsUntil = 0;
  private readonly told = new Set<string>();
  private pressed = false;
  private spun = false;

  say(text: string, seconds = 0): void {
    clearTimeout(this.timer);
    clearTimeout(this.next);
    this.el.textContent = text;
    this.el.classList.add('on');
    if (seconds) this.timer = window.setTimeout(() => { this.el.classList.remove('on'); }, seconds * 1000);
  }

  welcome(): void { if (!this.pressed) this.say('Go on, press your thumb in.'); }

  didPress(): void {
    if (this.pressed) return;
    this.pressed = true;
    if (this.spun) this.say('Lovely. Watch the green creep back.', 5);
    else this.say('Lovely. Now drag the wall to spin it.', 9);
  }

  didSpin(): void {
    if (this.spun) return;
    this.spun = true;
    if (this.pressed) this.say('Tap any place to ask why it is like that.', 7);
  }

  /** The first time each tool is used, say what it is good for. */
  didUse(tool: string): void {
    if (tool === 'raise') { this.didPress(); return; }
    this.pressed = true;
    const line = {
      carve: 'Scoop deep enough and the sea comes in.',
      smooth: 'Mmm. Soft hills.',
      water: 'Water runs downhill. Dig it a bowl.',
      heat: 'Careful, it scorches.',
      cool: 'Brrr. Even the sea can freeze.',
      volcano: 'Rumble. Lava makes new land.',
      meteor: 'Boom. That left a mark.',
      smash: 'Keep smashing. Some bits stay up.',
    }[tool];
    if (!line || this.told.has(tool)) return;
    this.told.add(tool);
    this.say(line, 4.5);
  }

  blaze(): void {
    const left = this.newsUntil - performance.now();
    if (left > 0) { this.next = window.setTimeout(() => { this.blaze(); }, left); return; }
    this.say('It\u2019s spreading! Water puts it out.', 5);
  }
  burntOut(): void { this.say('Burnt out. Ash makes good soil.', 5); }
  iceAge(): void { this.say('Brrr. You started an ice age.', 5); }

  ring(): void { this.say('You gave it a ring!', 6); }
  ready(kind: number): void { this.pressed = true; this.say(kind === 7 ? 'Pick a spot. Sorry, spot.' : 'Now tap where they should land.', 5); }
  blasted(grog: boolean): void { this.told.add('meteor'); this.say(grog ? 'Grog has left the planet.' : 'Oops. They were standing there.', 4.5); this.newsUntil = performance.now() + 2600; }
  dropped(kind: number, ok: boolean): void {
    this.pressed = true;
    const line = ok
      ? ['Woollies! They like it green.', 'Penguins! Keep it chilly.', 'Whales! Mind the ice.', 'Elephants! Big eaters.', 'Foxes. Watch your sheep.', 'Bears! They like it cold.', 'Off they go!', 'Uh oh. Undo sends Grog home.'][kind]!
      : ['Sheep need dry land.', 'Too warm for penguins there.', 'Whales need deep water.', 'Elephants need dry land.', 'Foxes need dry land.', 'Too warm for bears there.', 'The sky is full.', 'Two Grogs is plenty.'][kind]!;
    if (this.told.has(line) && ok) return;
    this.told.add(line);
    this.say(line, 4.5);
  }

  lake(): void { this.told.add('water'); this.pressed = true; this.say('A lake! Watch its shores turn green.', 5); }

  /** A discovery outranks the tips; the spin tip waits its turn. */
  island(): void {
    this.pressed = true;
    this.say('Oh! You made an island.', 4);
    if (!this.spun) this.next = window.setTimeout(() => { if (!this.spun) this.say('Drag the wall to spin it.', 6); }, 4000);
  }
}
