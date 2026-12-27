/**
 * Bekannte Getränkemarken, nur zum Erkennen beim Einsprechen neuer Artikel.
 * Legt selbst nie Artikel an. Eigene Marken aus dem Artikelstamm kommen automatisch dazu.
 */
/** Marken mit eindeutiger Warengruppe; Vorschlag in der Vorschau, dort änderbar */
export const BRAND_GROUP: Record<string, string> = Object.fromEntries(
  (
    [
      ['Saft', ['Hohes C', 'Albi', 'Granini', 'Valensina', 'Punica', 'Amecke', "Becker's Bester", 'Rabenhorst', 'Voelkel', 'Pago', "Rapp's", 'Vaihinger', 'Wolfra', 'Eckes', 'Innocent', 'True Fruits', 'Tropicana', 'Dr. Siemer']],
      ['Limonade', ['Coca-Cola', 'Pepsi', 'Fanta', 'Sprite', 'Mezzo Mix', 'Schwip Schwap', '7 Up', 'Mirinda', 'Sinalco', 'Afri Cola', 'Fritz-Kola', 'Bionade', 'Almdudler']],
      ['Energy', ['Red Bull', 'Monster', 'Rockstar']],
      ['Wasser', ['Volvic', 'Gerolsteiner', 'Evian', 'Vittel', 'Apollinaris']],
      ['Bier', ['Krombacher', 'Veltins', 'Bitburger', 'Warsteiner', "Beck's", 'Jever', 'Radeberger', 'Herforder', 'Barre', 'Paderborner', 'Hasseröder', 'König Pilsener', 'Erdinger', 'Franziskaner', 'Augustiner', 'Flensburger', 'Holsten', 'Astra', 'Oettinger', 'Detmolder', 'Rolinck']],
    ] as [string, string[]][]
  ).flatMap(([g, b]) => b.map((x) => [x, g])),
);
export const KNOWN_BRANDS: string[] = [
  // Säfte
  'Hohes C', 'Albi', 'Granini', 'Valensina', 'Punica', 'Amecke', "Becker's Bester", 'Rabenhorst', 'Voelkel', 'Pago', "Rapp's", 'Vaihinger', 'Wolfra', 'Eckes',
  'Pfanner', 'Innocent', 'True Fruits', 'Tropicana', 'Capri-Sun', 'Fruchttiger', 'Dr. Siemer', 'Alnatura', 'Gut & Günstig', 'EDEKA Bio', 'EDEKA',
  // Limonaden, Energy, Eistee
  'Coca-Cola', 'Pepsi', 'Fanta', 'Sprite', 'Mezzo Mix', 'Schwip Schwap', '7 Up', 'Mirinda', 'Sinalco', 'Afri Cola', 'Fritz-Kola', 'Bionade', 'Almdudler',
  'Paulaner', 'Red Bull', 'Monster', 'Rockstar', 'Lipton', 'Fuze Tea', 'Schweppes', 'Thomas Henry', 'Club-Mate', 'Vitamalz', 'Karamalz', 'Merkur',
  // Wasser
  'Volvic', 'Vio', 'Gerolsteiner', 'Adelholzener', 'Carolinen', 'Vilsa', 'Evian', 'Vittel', 'Apollinaris', 'Christinen',
  // Bier
  'Krombacher', 'Veltins', 'Bitburger', 'Warsteiner', "Beck's", 'Jever', 'Radeberger', 'Herforder', 'Barre', 'Paderborner', 'Hasseröder', 'König Pilsener',
  'Erdinger', 'Franziskaner', 'Augustiner', 'Flensburger', 'Holsten', 'Astra', 'Oettinger', 'Detmolder', 'Rolinck',
];
