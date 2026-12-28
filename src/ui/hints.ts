/** One line of text at a time, each shown when it is useful and then gone. */
export class Hints {
  private readonly el = document.getElementById('hint')!;
  private timer = 0;
  private next = 0;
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
    if (this.pressed) this.el.classList.remove('on');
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
    }[tool];
    if (!line || this.told.has(tool)) return;
    this.told.add(tool);
    this.say(line, 4.5);
  }

  blaze(): void { this.say('It\u2019s spreading! Water puts it out.', 5); }
  burntOut(): void { this.say('Burnt out. Ash makes good soil.', 5); }
  iceAge(): void { this.say('Brrr. You started an ice age.', 5); }

  lake(): void { this.told.add('water'); this.pressed = true; this.say('A lake! Watch its shores turn green.', 5); }

  /** A discovery outranks the tips; the spin tip waits its turn. */
  island(): void {
    this.pressed = true;
    this.say('Oh! You made an island.', 4);
    if (!this.spun) this.next = window.setTimeout(() => { if (!this.spun) this.say('Drag the wall to spin it.', 6); }, 4000);
  }
}
