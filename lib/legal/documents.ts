/**
 * Kanonické právní texty Studentského spolku Pupen, z.s. (CUST-002, SEC-034, SEC-035, SHP-038).
 * Texty jsou v kódu (ne v CMS), aby byly verzované v gitu a vždy úplné v obou jazycích.
 * CMS (site_page_contents.content_blocks) je smí přepsat jen záměrně postavenou stránkou z editoru.
 */

export type LegalLang = 'cs' | 'en';
export type LegalDocumentId = 'privacy' | 'terms' | 'shop' | 'trustbox';

export interface LegalSection {
  id: string;
  title: string;
  paragraphs?: string[];
  list?: string[];
  table?: { head: string[]; rows: string[][] };
}

export interface LegalDocument {
  id: LegalDocumentId;
  path: string;
  badge: string;
  title: string;
  intro: string;
  updated: string;
  sections: LegalSection[];
}

export const LEGAL_ENTITY = {
  name: 'Studentský spolek Pupen, z.s.',
  ico: '22694498',
  address: 'Kamýcká 129, 165 00 Praha – Suchdol',
  register: 'spolkový rejstřík vedený Městským soudem v Praze, sp. zn. L 18291',
  registerEn: 'Register of Associations kept by the Municipal Court in Prague, file no. L 18291',
  email: 'info@pupen.org',
  gdprEmail: 'gdpr@pupen.org',
  shopEmail: 'merch@pupen.org',
  web: 'pupen.org',
} as const;

const E = LEGAL_ENTITY;
const UPDATED_CS = 'Účinné od 12. 12. 2026';
const UPDATED_EN = 'Effective from 12 December 2026';

// ---------------------------------------------------------------------------
// Zásady ochrany osobních údajů

const privacyCs: LegalDocument = {
  id: 'privacy',
  path: 'ochrana-soukromi',
  badge: 'Ochrana osobních údajů',
  title: 'Zásady ochrany osobních údajů',
  intro:
    'Tyto zásady vysvětlují, jaké osobní údaje Studentský spolek Pupen, z.s. zpracovává, proč, jak dlouho a jaká máte práva. Řídíme se nařízením (EU) 2016/679 (GDPR) a zákonem č. 110/2019 Sb., o zpracování osobních údajů.',
  updated: UPDATED_CS,
  sections: [
    {
      id: 'spravce',
      title: '1. Správce osobních údajů',
      paragraphs: [
        `Správcem je ${E.name}, IČO ${E.ico}, se sídlem ${E.address}, zapsaný ve spolkový rejstřík vedený Městským soudem v Praze, sp. zn. L 18291 (dále jen „Pupen“ nebo „správce“).`,
        `Ve věcech ochrany osobních údajů nás kontaktujte na ${E.gdprEmail} nebo písemně na adrese sídla. Pověřence pro ochranu osobních údajů spolek nejmenoval, protože mu tato povinnost ze zákona nevzniká; žádosti vyřizuje pověřený člen výboru.`,
      ],
    },
    {
      id: 'ucely',
      title: '2. Účely zpracování a právní základy',
      table: {
        head: ['Účel', 'Údaje', 'Právní základ'],
        rows: [
          ['Uživatelský účet a členská sekce', 'jméno, e-mail, heslo (jen jako hash), nastavení účtu, 2FA / passkey klíče', 'plnění smlouvy – čl. 6 odst. 1 písm. b)'],
          ['Vedení členské základny', 'jméno, datum narození, kontakt, fakulta, obor a ročník, datum vzniku členství, funkce, podpis přihlášky', 'plnění stanov a smlouvy – čl. 6 odst. 1 písm. b); evidence členů – písm. c)'],
          ['Registrace na akce a vstupenky', 'jméno, e-mail, typ vstupenky, QR kód, stav platby, odbavení na místě', 'plnění smlouvy – čl. 6 odst. 1 písm. b)'],
          ['Platby, faktury a účetnictví', 'jméno, variabilní symbol, částka, číslo účtu plátce, doklady', 'právní povinnost – čl. 6 odst. 1 písm. c)'],
          ['E-shop a osobní odběr merche', 'jméno, e-mail, telefon, objednané zboží, kód výdeje', 'plnění smlouvy – čl. 6 odst. 1 písm. b)'],
          ['Newsletter', 'e-mail, jazyk, zvolená témata, potvrzení odběru', 'souhlas – čl. 6 odst. 1 písm. a)'],
          ['Kontaktní formulář, partneři, zpětná vazba', 'jméno, e-mail, organizace, obsah zprávy', 'oprávněný zájem odpovědět na dotaz – čl. 6 odst. 1 písm. f)'],
          ['Fotografie a videa z akcí', 'podobizna, záznam z akce', 'oprávněný zájem na dokumentaci činnosti spolku; u portrétů a propagace souhlas – čl. 6 odst. 1 písm. f) / a)'],
          ['Bezpečnost webu a prevence zneužití', 'IP adresa, identifikátor relace, záznamy o přihlášení a o úkonech administrátorů', 'oprávněný zájem – čl. 6 odst. 1 písm. f)'],
          ['Statistiky návštěvnosti', 'agregované údaje o návštěvách bez identifikace osoby', 'souhlas s analytickými cookies – čl. 6 odst. 1 písm. a)'],
        ],
      },
    },
    {
      id: 'doby',
      title: '3. Doby uchování',
      table: {
        head: ['Údaje', 'Jak dlouho'],
        rows: [
          ['Uživatelský účet', 'po dobu existence účtu; po zrušení účtu do 30 dnů smažeme nebo anonymizujeme'],
          ['Evidence členů a přihlášky', 'po dobu členství a 3 roky po jeho skončení (promlčecí lhůta pro případné nároky)'],
          ['Registrace na akce a vstupenky', '2 roky od konání akce, poté zůstává jen anonymní statistika účasti'],
          ['Účetní doklady a faktury', '10 let od konce účetního období (zákon o účetnictví a daňové předpisy)'],
          ['Objednávky e-shopu', 'po dobu záruky a 3 roky po ní; daňové doklady 10 let'],
          ['Newsletter', 'do odvolání souhlasu (odhlášení jedním kliknutím v každém e-mailu)'],
          ['Kontaktní a partnerské dotazy', '1 rok od vyřízení, u uzavřeného partnerství po dobu spolupráce a 3 roky po ní'],
          ['Bezpečnostní a auditní záznamy', '90 dní, poté šifrovaná záloha nejvýše 1 rok'],
          ['Fotografie z akcí', 'v archivu spolku trvale jako historická dokumentace; na požádání fotografii stáhneme z veřejného webu a sociálních sítí'],
          ['Ověřovací e-mail anonymní schránky důvěry', 'nejvýše 5 minut (viz Právní poučení schránky důvěry)'],
        ],
      },
    },
    {
      id: 'zpracovatele',
      title: '4. Zpracovatelé a příjemci',
      paragraphs: [
        'Portál provozujeme na vlastním virtuálním serveru spravovaném členy spolku. Databáze, přihlašování a úložiště souborů (Supabase) běží self-hosted na tomto serveru, nikoli v cloudu třetí strany. S každým zpracovatelem máme smlouvu o zpracování osobních údajů dle čl. 28 GDPR nebo se řídíme jeho standardními podmínkami zpracování.',
      ],
      list: [
        'Contabo GmbH (Německo, EU) – pronájem virtuálního serveru, na kterém běží web, databáze a záložní úložiště. Data jsou uložena v datovém centru v EU.',
        'Cloudflare, Inc. – DNS, ochrana před útoky a doručování obsahu (CDN). Při průchodu požadavku zpracovává IP adresu a technické údaje; přenos mimo EU je kryt standardními smluvními doložkami a rámcem EU–US Data Privacy Framework.',
        'Vlastní VPS spolku – aplikace, self-hosted Supabase (databáze, autentizace, úložiště), fronta e-mailů a lokální jazykový model Pupen Inteligence (dotazy neopouštějí server).',
        'Poskytovatel odchozí pošty (SMTP) – doručování systémových e-mailů, potvrzení registrací a newsletteru.',
        'Google Ireland Ltd. – jen pokud zvolíte přihlášení přes Google nebo vstupenku uložíte do Google Wallet; Apple Distribution International – jen při uložení do Apple Wallet.',
        'Banka spolku – příjem plateb převodem a QR platbou.',
        'Česká zemědělská univerzita v Praze a poskytovatelé dotací – jen v rozsahu nutném pro vyúčtování podpory (např. seznam účastníků akce).',
        'Orgány veřejné moci – pokud nám to ukládá zákon.',
      ],
    },
    {
      id: 'predani',
      title: '5. Předávání mimo EU a automatizované rozhodování',
      paragraphs: [
        'Osobní údaje ukládáme v Evropské unii. K přenosu mimo EU může dojít jen u služeb Cloudflare a Google/Apple uvedených výše, a to na základě rozhodnutí o odpovídající ochraně nebo standardních smluvních doložek.',
        'Nedochází k automatizovanému rozhodování ani profilování, které by pro vás mělo právní účinky. Funkce umělé inteligence (vyhledávání a asistent) před zpracováním dotazu maskují e-maily, telefonní čísla a rodná čísla a lze je centrálně vypnout.',
      ],
    },
    {
      id: 'prava',
      title: '6. Vaše práva',
      list: [
        'Právo na přístup – sdělíme, jaké údaje o vás zpracováváme, a poskytneme kopii. Export dat si člen stáhne sám v sekci Člen → Soukromí & GDPR.',
        'Právo na opravu nepřesných nebo neúplných údajů.',
        'Právo na výmaz („být zapomenut“), pokud údaje již nepotřebujeme nebo odvoláte souhlas a nebrání tomu zákonná povinnost (např. účetnictví).',
        'Právo na omezení zpracování po dobu řešení vaší námitky nebo sporu o přesnost.',
        'Právo na přenositelnost údajů ve strojově čitelném formátu (JSON).',
        'Právo vznést námitku proti zpracování na základě oprávněného zájmu, včetně fotografií z akcí.',
        'Právo kdykoli odvolat souhlas, aniž by tím byla dotčena zákonnost dřívějšího zpracování.',
        'Právo podat stížnost u Úřadu pro ochranu osobních údajů, Pplk. Sochora 27, 170 00 Praha 7, www.uoou.cz.',
      ],
      paragraphs: [
        `Žádost pošlete na ${E.gdprEmail}. Vyřídíme ji bez zbytečného odkladu, nejpozději do 1 měsíce; ve složitých případech lze lhůtu prodloužit o další 2 měsíce, o čemž vás informujeme. Vyřízení je bezplatné.`,
      ],
    },
    {
      id: 'zabezpeceni',
      title: '7. Zabezpečení',
      paragraphs: [
        'Spojení s webem je šifrované (TLS). Hesla ukládáme jen jako kryptografický hash, administrátoři používají dvoufázové ověření nebo passkey. Přístup k údajům mají jen pověření členové výboru v rozsahu své role; úkony administrátorů se zaznamenávají do auditního logu. Citlivé obsahy (anonymní schránka důvěry, členský chat) jsou šifrované.',
      ],
    },
    {
      id: 'cookies',
      title: '8. Cookies',
      paragraphs: [
        'Nezbytné cookies (přihlášení, jazyk, bezpečnost) používáme bez souhlasu. Analytické cookies jen se souhlasem, který můžete kdykoli změnit odkazem „Nastavení cookies“ v patičce. Podrobnosti najdete na stránce Cookies.',
      ],
    },
  ],
};

const privacyEn: LegalDocument = {
  id: 'privacy',
  path: 'ochrana-soukromi',
  badge: 'Data protection',
  title: 'Privacy Policy',
  intro:
    'This policy explains what personal data Studentský spolek Pupen, z.s. (Pupen Student Association) processes, why, for how long and what your rights are. We comply with Regulation (EU) 2016/679 (GDPR) and Czech Act No. 110/2019 Coll.',
  updated: UPDATED_EN,
  sections: [
    {
      id: 'spravce',
      title: '1. Data controller',
      paragraphs: [
        `The controller is ${E.name}, company ID ${E.ico}, registered office ${E.address}, Czech Republic, entered in the ${E.registerEn} ("Pupen" or "controller").`,
        `For data protection matters contact us at ${E.gdprEmail} or by post at our registered office. The association has not appointed a Data Protection Officer as it is not legally required to; requests are handled by an authorised board member.`,
      ],
    },
    {
      id: 'ucely',
      title: '2. Purposes and legal bases',
      table: {
        head: ['Purpose', 'Data', 'Legal basis'],
        rows: [
          ['User account and member area', 'name, e-mail, password (hash only), account settings, 2FA / passkey keys', 'contract – Art. 6(1)(b)'],
          ['Membership records', 'name, date of birth, contact, faculty, field and year of study, membership start, role, application signature', 'articles of association and contract – Art. 6(1)(b); member register – Art. 6(1)(c)'],
          ['Event registration and tickets', 'name, e-mail, ticket type, QR code, payment status, check-in', 'contract – Art. 6(1)(b)'],
          ['Payments, invoices and accounting', 'name, payment reference, amount, payer account number, documents', 'legal obligation – Art. 6(1)(c)'],
          ['E-shop and merch pick-up', 'name, e-mail, phone, ordered goods, pick-up code', 'contract – Art. 6(1)(b)'],
          ['Newsletter', 'e-mail, language, selected topics, subscription confirmation', 'consent – Art. 6(1)(a)'],
          ['Contact form, partners, feedback', 'name, e-mail, organisation, message', 'legitimate interest in replying – Art. 6(1)(f)'],
          ['Event photos and videos', 'likeness, recording of the event', 'legitimate interest in documenting our activities; consent for portraits and promotion – Art. 6(1)(f) / (a)'],
          ['Website security and abuse prevention', 'IP address, session identifier, sign-in records and admin action logs', 'legitimate interest – Art. 6(1)(f)'],
          ['Visitor statistics', 'aggregated, non-identifying visit data', 'consent to analytics cookies – Art. 6(1)(a)'],
        ],
      },
    },
    {
      id: 'doby',
      title: '3. Retention periods',
      table: {
        head: ['Data', 'How long'],
        rows: [
          ['User account', 'while the account exists; deleted or anonymised within 30 days of closure'],
          ['Membership records and applications', 'for the duration of membership and 3 years after it ends (limitation period)'],
          ['Event registrations and tickets', '2 years after the event, then only anonymous attendance statistics remain'],
          ['Accounting documents and invoices', '10 years from the end of the accounting period (accounting and tax law)'],
          ['E-shop orders', 'for the warranty period plus 3 years; tax documents 10 years'],
          ['Newsletter', 'until you withdraw consent (one-click unsubscribe in every e-mail)'],
          ['Contact and partner enquiries', '1 year after resolution; for active partnerships for the duration of cooperation plus 3 years'],
          ['Security and audit logs', '90 days, then an encrypted backup for at most 1 year'],
          ['Event photos', 'kept permanently in the association archive as historical documentation; on request we remove a photo from the public website and social media'],
          ['Anonymous trust box verification e-mail', 'at most 5 minutes (see Trust Box Legal Notice)'],
        ],
      },
    },
    {
      id: 'zpracovatele',
      title: '4. Processors and recipients',
      paragraphs: [
        'The portal runs on our own virtual server administered by association members. The database, authentication and file storage (Supabase) are self-hosted on this server, not in a third-party cloud. Every processor is bound by a data processing agreement under Art. 28 GDPR or its standard data processing terms.',
      ],
      list: [
        'Contabo GmbH (Germany, EU) – virtual server rental hosting the website, database and backup storage in an EU data centre.',
        'Cloudflare, Inc. – DNS, attack protection and content delivery (CDN). It processes IP addresses and technical data in transit; transfers outside the EU are covered by Standard Contractual Clauses and the EU–US Data Privacy Framework.',
        'The association’s own VPS – application, self-hosted Supabase (database, authentication, storage), e-mail queue and the local language model Pupen Intelligence (queries never leave the server).',
        'Outgoing mail (SMTP) provider – delivery of system e-mails, registration confirmations and the newsletter.',
        'Google Ireland Ltd. – only if you sign in with Google or save a ticket to Google Wallet; Apple Distribution International – only when saving to Apple Wallet.',
        'The association’s bank – receiving bank transfers and QR payments.',
        'Czech University of Life Sciences Prague and grant providers – only as needed to account for funding (e.g. event attendee lists).',
        'Public authorities – where required by law.',
      ],
    },
    {
      id: 'predani',
      title: '5. Transfers outside the EU and automated decisions',
      paragraphs: [
        'We store personal data in the European Union. Transfers outside the EU may occur only with the Cloudflare and Google/Apple services listed above, based on an adequacy decision or Standard Contractual Clauses.',
        'There is no automated decision-making or profiling with legal effects for you. AI features (search and assistant) mask e-mail addresses, phone numbers and Czech birth numbers before processing a query and can be switched off centrally.',
      ],
    },
    {
      id: 'prava',
      title: '6. Your rights',
      list: [
        'Right of access – we will tell you what data we process about you and provide a copy. Members can download an export themselves under Member → Privacy & GDPR.',
        'Right to rectification of inaccurate or incomplete data.',
        'Right to erasure ("to be forgotten") where we no longer need the data or you withdraw consent, unless a legal obligation (e.g. accounting) prevents it.',
        'Right to restriction of processing while your objection or accuracy dispute is being resolved.',
        'Right to data portability in a machine-readable format (JSON).',
        'Right to object to processing based on legitimate interest, including event photos.',
        'Right to withdraw consent at any time without affecting the lawfulness of prior processing.',
        'Right to lodge a complaint with the Czech Office for Personal Data Protection (ÚOOÚ), Pplk. Sochora 27, 170 00 Prague 7, www.uoou.cz.',
      ],
      paragraphs: [
        `Send requests to ${E.gdprEmail}. We will respond without undue delay and within one month at the latest; for complex requests this may be extended by two further months, in which case we will let you know. Handling requests is free of charge.`,
      ],
    },
    {
      id: 'zabezpeceni',
      title: '7. Security',
      paragraphs: [
        'Connections to the website are encrypted (TLS). Passwords are stored only as cryptographic hashes and administrators use two-factor authentication or passkeys. Only authorised board members can access data, limited to their role, and administrator actions are recorded in an audit log. Sensitive content (anonymous trust box, member chat) is encrypted.',
      ],
    },
    {
      id: 'cookies',
      title: '8. Cookies',
      paragraphs: [
        'Essential cookies (sign-in, language, security) are used without consent. Analytics cookies are used only with your consent, which you can change at any time via "Cookie settings" in the footer. See the Cookies page for details.',
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Podmínky užití portálu

const termsCs: LegalDocument = {
  id: 'terms',
  path: 'tos',
  badge: 'Právní dokument',
  title: 'Podmínky užití portálu',
  intro: `Tyto podmínky upravují užívání webu ${E.web}, členské sekce a souvisejících služeb, které provozuje ${E.name}, IČO ${E.ico}, se sídlem ${E.address}. Používáním portálu s nimi vyjadřujete souhlas.`,
  updated: UPDATED_CS,
  sections: [
    {
      id: 'ucet',
      title: '1. Uživatelský účet',
      paragraphs: [
        'Veřejná část webu je dostupná bez registrace. Účet může založit každý, kdo je starší 15 let; členská sekce je určena řádným členům spolku. Při registraci uvádějte pravdivé údaje a chraňte své přihlašovací údaje, včetně druhého faktoru nebo passkey.',
        'Účet je nepřenosný. Podezření na zneužití nám neprodleně oznamte na info@pupen.org. Účet můžete kdykoli zrušit v nastavení nebo e-mailem.',
      ],
    },
    {
      id: 'clenstvi',
      title: '2. Členství',
      paragraphs: [
        'Členství ve spolku vzniká schválením přihlášky výborem podle stanov spolku a zaplacením členského příspěvku, pokud je stanoven. Práva a povinnosti členů upravují stanovy; tyto podmínky je nenahrazují. Digitální členská kartička je platná po dobu trvání členství.',
      ],
    },
    {
      id: 'akce',
      title: '3. Akce, registrace a vstupenky',
      paragraphs: [
        'Registrací na akci nebo zakoupením vstupenky vzniká smlouva se spolkem jako pořadatelem. Podrobnosti (kapacita, cena, storno podmínky, pořadník) jsou uvedeny u každé akce. Vstupenka s QR kódem je platná jen pro jeden vstup a nelze ji kopírovat.',
        'Jelikož jde o služby spojené s volným časem poskytované v určeném termínu, nelze od smlouvy o vstupence odstoupit bez udání důvodu (§ 1837 písm. j) občanského zákoníku). Pokud spolek akci zruší, vrátí celé vstupné do 14 dnů na účet, ze kterého bylo zaplaceno.',
        'Na akcích spolek pořizuje fotografie a videa pro dokumentaci činnosti. Při registraci můžete udělit volitelný souhlas s focením pro propagaci; bez něj vás nebudeme cíleně portrétovat a na požádání fotografii stáhneme.',
      ],
    },
    {
      id: 'chovani',
      title: '4. Pravidla chování',
      list: [
        'Nepublikujte obsah, který je protiprávní, urážlivý, diskriminační, obtěžující nebo porušuje práva třetích osob.',
        'Neobcházejte zabezpečení, nezkoušejte cizí účty a neautomatizujte hromadné dotazy na portál.',
        'Nepoužívejte portál k reklamě nebo rozesílání nevyžádaných sdělení.',
        'Spolek může obsah porušující tato pravidla odstranit a účet dočasně nebo trvale omezit. O důvodu vás informujeme, pokud to nebrání zákon nebo bezpečnost.',
      ],
    },
    {
      id: 'obsah',
      title: '5. Obsah a autorská práva',
      paragraphs: [
        'Texty, fotografie, grafika a zdrojový kód portálu jsou chráněny autorským právem spolku nebo jeho autorů. Pro osobní a nekomerční účely je můžete sdílet s uvedením zdroje; jiné užití vyžaduje náš písemný souhlas.',
        'Nahráním obsahu (např. příspěvku v burze, fotografie nebo komentáře) udělujete spolku bezúplatnou nevýhradní licenci k jeho zobrazení na portálu po dobu jeho zveřejnění.',
      ],
    },
    {
      id: 'ai',
      title: '6. Funkce umělé inteligence',
      paragraphs: [
        'Pupen Inteligence odpovídá na základě veřejných textů webu a běží na serveru spolku. Odpovědi jsou orientační a nenahrazují oficiální informace univerzity ani stanovy. Do dotazů nevkládejte osobní údaje; e-maily, telefonní a rodná čísla se automaticky maskují.',
      ],
    },
    {
      id: 'odpovednost',
      title: '7. Dostupnost a odpovědnost',
      paragraphs: [
        'Portál provozují dobrovolníci a poskytujeme jej tak, jak je. Usilujeme o jeho nepřetržitý chod, ale nezaručujeme dostupnost bez výpadků. Neodpovídáme za obsah externích odkazů (partneři, slevy). Tím nejsou dotčena práva spotřebitele, která nelze smluvně vyloučit.',
      ],
    },
    {
      id: 'zaver',
      title: '8. Závěrečná ustanovení',
      paragraphs: [
        'Vztahy neupravené těmito podmínkami se řídí právem České republiky, zejména občanským zákoníkem. Prodej zboží v e-shopu upravují samostatné Obchodní podmínky a reklamační řád. Zpracování osobních údajů popisují Zásady ochrany osobních údajů.',
        'Podmínky můžeme přiměřeně měnit; o podstatné změně informujeme registrované uživatele e-mailem nejméně 14 dní předem. Pokud se změnou nesouhlasíte, můžete účet zrušit.',
        'Spotřebitel se může obrátit na Českou obchodní inspekci (www.coi.cz) jako subjekt mimosoudního řešení spotřebitelských sporů.',
      ],
    },
  ],
};

const termsEn: LegalDocument = {
  id: 'terms',
  path: 'tos',
  badge: 'Legal document',
  title: 'Portal Terms of Use',
  intro: `These terms govern the use of ${E.web}, the member area and related services operated by ${E.name}, company ID ${E.ico}, registered office ${E.address}, Czech Republic. By using the portal you agree to them.`,
  updated: UPDATED_EN,
  sections: [
    {
      id: 'ucet',
      title: '1. User account',
      paragraphs: [
        'The public part of the website is available without registration. Anyone aged 15 or over can create an account; the member area is intended for full members of the association. Provide accurate information and protect your credentials, including your second factor or passkey.',
        'Accounts are non-transferable. Report any suspected misuse to info@pupen.org without delay. You can close your account at any time in settings or by e-mail.',
      ],
    },
    {
      id: 'clenstvi',
      title: '2. Membership',
      paragraphs: [
        'Membership begins when the board approves your application under the articles of association and any membership fee is paid. Members’ rights and obligations are governed by the articles; these terms do not replace them. The digital membership card is valid for the duration of membership.',
      ],
    },
    {
      id: 'akce',
      title: '3. Events, registration and tickets',
      paragraphs: [
        'Registering for an event or buying a ticket creates a contract with the association as organiser. Details (capacity, price, cancellation terms, waitlist) are listed with each event. A QR ticket is valid for a single entry and must not be copied.',
        'As these are leisure services provided on a specific date, you cannot withdraw from a ticket contract without giving a reason (Section 1837(j) of the Czech Civil Code). If the association cancels an event, the full price is refunded within 14 days to the account it was paid from.',
        'The association takes photos and videos at events to document its activities. When registering you may give optional consent to being photographed for promotion; without it we will not take targeted portraits of you and will remove a photo on request.',
      ],
    },
    {
      id: 'chovani',
      title: '4. Code of conduct',
      list: [
        'Do not publish content that is unlawful, offensive, discriminatory, harassing or infringes the rights of others.',
        'Do not bypass security, try to access other accounts or automate bulk requests to the portal.',
        'Do not use the portal for advertising or unsolicited messages.',
        'The association may remove content breaching these rules and temporarily or permanently restrict an account. We will tell you why unless the law or security prevents it.',
      ],
    },
    {
      id: 'obsah',
      title: '5. Content and copyright',
      paragraphs: [
        'Texts, photos, graphics and source code of the portal are protected by the copyright of the association or their authors. You may share them for personal, non-commercial purposes with attribution; any other use requires our written consent.',
        'By uploading content (e.g. a marketplace listing, photo or comment) you grant the association a free, non-exclusive licence to display it on the portal for as long as it is published.',
      ],
    },
    {
      id: 'ai',
      title: '6. Artificial intelligence features',
      paragraphs: [
        'Pupen Intelligence answers based on the public texts of the website and runs on the association’s server. Answers are indicative and do not replace official university information or the articles of association. Do not include personal data in queries; e-mails, phone numbers and birth numbers are masked automatically.',
      ],
    },
    {
      id: 'odpovednost',
      title: '7. Availability and liability',
      paragraphs: [
        'The portal is run by volunteers and provided as is. We strive for continuous operation but do not guarantee uninterrupted availability. We are not responsible for the content of external links (partners, discounts). This does not affect consumer rights that cannot be excluded by contract.',
      ],
    },
    {
      id: 'zaver',
      title: '8. Final provisions',
      paragraphs: [
        'Matters not covered by these terms are governed by Czech law, in particular the Civil Code. Sales in the e-shop are governed by separate Shop Terms and Complaints Policy. Processing of personal data is described in the Privacy Policy.',
        'We may reasonably amend these terms; we will notify registered users of any material change by e-mail at least 14 days in advance. If you disagree with a change, you may close your account.',
        'Consumers may contact the Czech Trade Inspection Authority (www.coi.cz) as the out-of-court consumer dispute resolution body.',
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Obchodní podmínky a reklamační řád e-shopu

const shopCs: LegalDocument = {
  id: 'shop',
  path: 'obchodni-podminky',
  badge: 'E-shop',
  title: 'Obchodní podmínky a reklamační řád e-shopu',
  intro: `Tyto obchodní podmínky upravují prodej zboží (merche) v e-shopu na ${E.web}/merch. Prodávajícím je ${E.name}, IČO ${E.ico}, se sídlem ${E.address}, zapsaný ve spolkový rejstřík vedený Městským soudem v Praze, sp. zn. L 18291. Prodej je vedlejší hospodářskou činností spolku a jeho výtěžek slouží výhradně k financování hlavní činnosti spolku.`,
  updated: UPDATED_CS,
  sections: [
    {
      id: 'kontakt',
      title: '1. Kontakt na prodávajícího',
      paragraphs: [
        `E-mail: ${E.shopEmail}, korespondenční adresa: ${E.address}. Spolek není plátcem DPH; uvedené ceny jsou konečné.`,
      ],
    },
    {
      id: 'objednavka',
      title: '2. Objednávka a uzavření smlouvy',
      paragraphs: [
        'Prezentace zboží v e-shopu je výzvou k podání nabídky. Odesláním objednávky podáváte závazný návrh kupní smlouvy; smlouva je uzavřena okamžikem, kdy vám doručíme e-mailové potvrzení objednávky. Před odesláním můžete objednávku zkontrolovat a opravit.',
        'Při omezeném množství zboží rozhoduje pořadí přijatých plateb. Pokud zboží nelze dodat, informujeme vás a vrátíme již zaplacenou částku.',
      ],
    },
    {
      id: 'platba',
      title: '3. Cena a platba',
      paragraphs: [
        'Kupní cenu uhradíte bankovním převodem nebo QR platbou na účet spolku s uvedeným variabilním symbolem, a to do 7 dnů od potvrzení objednávky. Při osobním odběru lze po domluvě zaplatit i na místě. Neuhrazená objednávka se po uplynutí lhůty automaticky ruší. Daňový doklad vystavíme elektronicky.',
      ],
    },
    {
      id: 'odber',
      title: '4. Osobní odběr',
      paragraphs: [
        'Zboží předáváme osobním odběrem, zpravidla v areálu ČZU, Kamýcká 129, Praha – Suchdol, v termínu a místě, které vám oznámíme e-mailem po připsání platby. Při převzetí se prokážete výdejním kódem z potvrzení objednávky. Zboží si vyzvedněte do 30 dnů od oznámení; jinak vás vyzveme a po marném uplynutí dalších 14 dnů můžeme od smlouvy odstoupit a vrátit kupní cenu.',
        'Vlastnické právo a nebezpečí škody na zboží přechází na kupujícího převzetím. Zboží při převzetí zkontrolujte; zjevné vady uveďte rovnou na místě.',
      ],
    },
    {
      id: 'odstoupeni',
      title: '5. Odstoupení od smlouvy do 14 dnů',
      paragraphs: [
        'Jako spotřebitel můžete od smlouvy uzavřené prostřednictvím e-shopu odstoupit bez udání důvodu do 14 dnů od převzetí zboží (§ 1829 občanského zákoníku). Stačí poslat jednoznačné prohlášení na merch@pupen.org, například: „Odstupuji od kupní smlouvy č. objednávky … ze dne … Jméno, e-mail, číslo účtu pro vrácení peněz.“',
        'Zboží vraťte nejpozději do 14 dnů od odstoupení, a to osobně po domluvě nebo poštou na adresu sídla; náklady na vrácení nesete vy. Peníze vrátíme do 14 dnů od odstoupení stejným způsobem, jakým jste platili, nejdříve však po vrácení zboží. Za snížení hodnoty zboží v důsledku nakládání jinak, než je nutné k seznámení se s ním (např. nošení, praní), můžete odpovídat.',
        'Odstoupit nelze u zboží upraveného podle vašeho přání (např. potisk se jménem) a u vstupenek na akce konané v určeném termínu (§ 1837 občanského zákoníku).',
      ],
    },
    {
      id: 'reklamace',
      title: '6. Reklamační řád',
      paragraphs: [
        'Prodávající odpovídá za to, že zboží při převzetí nemá vady. Vadu, která se projeví do 24 měsíců od převzetí, můžete reklamovat (§ 2161 a násl. občanského zákoníku). Projeví-li se vada do jednoho roku, má se za to, že zboží bylo vadné již při převzetí.',
        'Reklamaci uplatněte e-mailem na merch@pupen.org s číslem objednávky, popisem vady a fotografií; zboží pak předáte osobně nebo zašlete na adresu sídla. Přijetí reklamace písemně potvrdíme.',
        'Reklamaci vyřídíme včetně odstranění vady do 30 dnů od jejího uplatnění, pokud se nedohodneme na delší lhůtě. Můžete požadovat opravu nebo výměnu zboží; není-li to možné nebo neproběhne-li náprava včas, máte nárok na přiměřenou slevu nebo odstoupení od smlouvy. Oprávněná reklamace je bezplatná a náhradu účelně vynaložených nákladů vám uhradíme.',
        'Záruka se nevztahuje na běžné opotřebení, vady způsobené nevhodným praním či používáním v rozporu s návodem na etiketě ani na vady, pro které byla poskytnuta sleva.',
      ],
    },
    {
      id: 'spory',
      title: '7. Stížnosti a mimosoudní řešení sporů',
      paragraphs: [
        'Stížnosti vyřizujeme na merch@pupen.org. K mimosoudnímu řešení spotřebitelských sporů je příslušná Česká obchodní inspekce, Ústřední inspektorát – oddělení ADR, Gorazdova 1969/24, 120 00 Praha 2, www.adr.coi.cz.',
      ],
    },
    {
      id: 'zaver',
      title: '8. Závěrečná ustanovení',
      paragraphs: [
        'Tyto podmínky se řídí právem České republiky. Zpracování osobních údajů kupujících popisují Zásady ochrany osobních údajů. Znění podmínek účinné v okamžiku odeslání objednávky je součástí kupní smlouvy.',
      ],
    },
  ],
};

const shopEn: LegalDocument = {
  id: 'shop',
  path: 'obchodni-podminky',
  badge: 'E-shop',
  title: 'Shop Terms and Complaints Policy',
  intro: `These terms govern the sale of goods (merchandise) in the e-shop at ${E.web}/merch. The seller is ${E.name}, company ID ${E.ico}, registered office ${E.address}, Czech Republic, entered in the ${E.registerEn}. Sales are a secondary economic activity of the association and all proceeds fund its main, non-profit activities.`,
  updated: UPDATED_EN,
  sections: [
    {
      id: 'kontakt',
      title: '1. Seller contact',
      paragraphs: [`E-mail: ${E.shopEmail}, postal address: ${E.address}. The association is not a VAT payer; prices shown are final.`],
    },
    {
      id: 'objednavka',
      title: '2. Orders and conclusion of contract',
      paragraphs: [
        'Goods shown in the e-shop are an invitation to make an offer. By submitting an order you make a binding offer to conclude a purchase contract; the contract is concluded when we e-mail you the order confirmation. You can review and correct the order before submitting it.',
        'Where stock is limited, the order in which payments are received decides. If goods cannot be supplied, we will inform you and refund any amount paid.',
      ],
    },
    {
      id: 'platba',
      title: '3. Price and payment',
      paragraphs: [
        'Pay the price by bank transfer or QR payment to the association’s account with the payment reference shown, within 7 days of the order confirmation. For personal pick-up, payment on the spot is possible by arrangement. Unpaid orders are cancelled automatically after the deadline. Invoices are issued electronically.',
      ],
    },
    {
      id: 'odber',
      title: '4. Personal pick-up',
      paragraphs: [
        'Goods are handed over by personal pick-up, usually on the CZU campus, Kamýcká 129, Prague – Suchdol, at a time and place we e-mail you once payment is received. Show the pick-up code from your order confirmation. Please collect the goods within 30 days of notification; otherwise we will remind you and, after a further 14 days, may withdraw from the contract and refund the price.',
        'Ownership and risk of damage pass to the buyer on collection. Please check the goods on collection and report obvious defects on the spot.',
      ],
    },
    {
      id: 'odstoupeni',
      title: '5. 14-day right of withdrawal',
      paragraphs: [
        'As a consumer you may withdraw from a contract concluded via the e-shop without giving a reason within 14 days of receiving the goods (Section 1829 of the Czech Civil Code). Simply send a clear statement to merch@pupen.org, for example: "I withdraw from purchase contract order no. … dated … Name, e-mail, bank account for the refund."',
        'Return the goods within 14 days of withdrawal, in person by arrangement or by post to our registered office; you bear the cost of return. We will refund you within 14 days of withdrawal using the same payment method, but not before the goods are returned. You may be liable for any diminished value resulting from handling beyond what is necessary to examine the goods (e.g. wearing, washing).',
        'Withdrawal does not apply to goods customised to your specification (e.g. name printing) or to tickets for events held on a specific date (Section 1837 of the Civil Code).',
      ],
    },
    {
      id: 'reklamace',
      title: '6. Complaints policy',
      paragraphs: [
        'The seller is responsible for the goods being free of defects on collection. You may claim a defect that appears within 24 months of collection (Section 2161 et seq. of the Civil Code). A defect appearing within one year is presumed to have existed on collection.',
        'Submit a claim by e-mail to merch@pupen.org with the order number, a description and a photo of the defect; then hand over the goods in person or send them to our registered office. We will confirm receipt of the claim in writing.',
        'We will resolve the claim, including remedying the defect, within 30 days unless we agree on a longer period. You may request repair or replacement; if that is not possible or not done in time, you are entitled to a reasonable discount or to withdraw from the contract. A justified claim is free of charge and we will reimburse reasonably incurred costs.',
        'The warranty does not cover normal wear and tear, defects caused by improper washing or use contrary to the care label, or defects for which a discount was given.',
      ],
    },
    {
      id: 'spory',
      title: '7. Complaints and out-of-court dispute resolution',
      paragraphs: [
        'Complaints are handled at merch@pupen.org. The body competent for out-of-court resolution of consumer disputes is the Czech Trade Inspection Authority, ADR department, Gorazdova 1969/24, 120 00 Prague 2, www.adr.coi.cz.',
      ],
    },
    {
      id: 'zaver',
      title: '8. Final provisions',
      paragraphs: [
        'These terms are governed by Czech law. Processing of buyers’ personal data is described in the Privacy Policy. The version of these terms in force when the order is submitted forms part of the purchase contract.',
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Právní poučení anonymní schránky důvěry

const trustboxCs: LegalDocument = {
  id: 'trustbox',
  path: 'anonymni-schranka',
  badge: 'Schránka důvěry',
  title: 'Právní poučení anonymní schránky důvěry',
  intro:
    'Anonymní schránka důvěry slouží k bezpečnému oznámení obtěžování, diskriminace, ohrožení bezpečnosti nebo jiných problémů ve studiu a ve spolku. Níže přesně popisujeme, co se s vašimi údaji děje.',
  updated: UPDATED_CS,
  sections: [
    {
      id: 'overeni',
      title: '1. Ověření školním e-mailem a jeho smazání do 5 minut',
      paragraphs: [
        'Abychom schránku chránili před zneužitím, ověřujeme, že podnět podává člověk z ČZU. Zadáte adresu na doméně czu.cz nebo jakékoli její subdoméně (*.czu.cz, např. @studenti.czu.cz) a na ni vám pošleme šestimístný kód.',
        'E-mailová adresa je uložena v dočasné ověřovací tabulce nejvýše 5 minut. Ihned po zadání správného kódu a odeslání podnětu ji smažeme – ještě před tím, než se podnět uloží, takže v databázi nikdy neexistuje e-mail a podnět současně a nelze je spolu propojit. Nedokončené pokusy automaticky mažeme po uplynutí 5 minut; po 5 chybných pokusech o kód se ověření zruší.',
        'Na adresu odešleme pouze ověřovací kód a po podání tajný kód podnětu. Tyto e-maily odcházejí přímo, mimo běžnou e-mailovou frontu, a neukládají se do historie odeslaných zpráv ani do auditních záznamů.',
      ],
    },
    {
      id: 'logovani',
      title: '2. Nulové logování IP adres a zařízení',
      paragraphs: [
        'U anonymní schránky neukládáme ani nelogujeme IP adresu, identifikátor prohlížeče (User-Agent), otisk zařízení ani cookies pro sledování – nikam: do databáze, auditního logu, chybových hlášení ani konzole serveru. Odpovědi serveru jsou označeny tak, aby je neukládaly mezipaměti.',
        'Jako ochrana proti zahlcení se používá jen omezení počtu požadavků v 10minutovém okně. Klíčem není IP adresa, ale její jednosměrný otisk (HMAC) s denně měněnou solí, ze kterého IP adresu nelze zpětně zjistit a který nelze propojit napříč dny. Spojení prochází službou Cloudflare, která může IP adresu technicky zpracovat pro ochranu před útoky; spolek k těmto údajům nemá přístup ve vazbě na podněty.',
      ],
    },
    {
      id: 'sifrovani',
      title: '3. Šifrování obsahu AES-256-GCM',
      paragraphs: [
        'Předmět, text podnětu i všechny následné zprávy jsou před uložením zašifrovány algoritmem AES-256-GCM s náhodným inicializačním vektorem pro každou zprávu. Klíč je uložen odděleně od databáze, pouze v konfiguraci serveru. Obsah tak nelze přečíst ani z databázové zálohy.',
        'Tajný kód, kterým se vracíte do anonymního chatu, ukládáme jen jako jednosměrný hash s tajným „pepřem“. Pokud kód ztratíte, nikdo – ani správci – ho nemůže obnovit.',
      ],
    },
    {
      id: 'kdo',
      title: '4. Kdo podnět čte',
      paragraphs: [
        'Obsah vidí jen nejvýše dvě pověřené osoby určené výborem, které jsou vázány mlčenlivostí. Na podnět reagujeme zpravidla do 48 hodin. S podnětem nakládáme důvěrně a bez vašeho výslovného souhlasu (vložení kontaktu v chatu) se vás nebudeme snažit identifikovat.',
      ],
    },
    {
      id: 'meze',
      title: '5. Meze anonymity a zákonné povinnosti',
      list: [
        'Anonymitu může prolomit obsah, který sami napíšete (jména, popis situace, styl psaní). Uvádějte jen to, co je pro řešení nutné.',
        'Schránka není tísňová linka. Při bezprostředním ohrožení volejte 112 nebo 158.',
        'Oznámení některých závažných trestných činů ukládá zákon (§ 367 a § 368 trestního zákoníku). Pokud by podnět takovou povinnost zakládal, pověřené osoby ji splní; předat mohou jen obsah podnětu, protože vaši identitu neznáme.',
        'Schránka spolku není vnitřním oznamovacím systémem podle zákona č. 171/2023 Sb., o ochraně oznamovatelů, ani nenahrazuje kanály univerzity (např. ombudsman ČZU).',
        'Podnět můžete v chatu kdykoli požádat o smazání; uzavřené podněty pověřené osoby smažou nejpozději 1 rok po uzavření.',
      ],
    },
    {
      id: 'spravce',
      title: '6. Správce a vaše práva',
      paragraphs: [
        `Správcem je ${E.name}, IČO ${E.ico}, ${E.address}. Právním základem je oprávněný zájem spolku na bezpečném prostředí (čl. 6 odst. 1 písm. f) GDPR). Protože podnět nelze přiřadit konkrétní osobě, práva subjektu údajů uplatníte prostřednictvím anonymního chatu s tajným kódem. Ostatní informace najdete v Zásadách ochrany osobních údajů.`,
      ],
    },
  ],
};

const trustboxEn: LegalDocument = {
  id: 'trustbox',
  path: 'anonymni-schranka',
  badge: 'Trust box',
  title: 'Anonymous Trust Box Legal Notice',
  intro:
    'The anonymous trust box lets you safely report harassment, discrimination, safety threats or other problems in your studies or the association. Below we describe exactly what happens to your data.',
  updated: UPDATED_EN,
  sections: [
    {
      id: 'overeni',
      title: '1. University e-mail verification, deleted within 5 minutes',
      paragraphs: [
        'To protect the box from abuse we verify that reports come from someone at CZU. You enter an address on the czu.cz domain or any of its subdomains (*.czu.cz, e.g. @studenti.czu.cz) and we send a six-digit code to it.',
        'The e-mail address is stored in a temporary verification table for at most 5 minutes. As soon as you enter the correct code and submit the report it is deleted – before the report is saved, so the database never holds the e-mail and the report at the same time and they cannot be linked. Unfinished attempts are deleted automatically after 5 minutes; after 5 wrong code attempts the verification is cancelled.',
        'We only send the verification code and, after submission, the secret report code to that address. These e-mails are sent directly, outside the regular e-mail queue, and are not stored in the sent-mail history or audit logs.',
      ],
    },
    {
      id: 'logovani',
      title: '2. Zero logging of IP addresses and devices',
      paragraphs: [
        'For the anonymous trust box we do not store or log your IP address, browser identifier (User-Agent), device fingerprint or tracking cookies anywhere – not in the database, audit log, error reports or server console. Server responses are marked so that caches do not store them.',
        'The only abuse protection is rate limiting within a 10-minute window. Its key is not the IP address but a one-way fingerprint (HMAC) with a daily rotating salt, from which the IP cannot be recovered and which cannot be linked across days. Connections pass through Cloudflare, which may technically process the IP address for attack protection; the association has no access to such data in connection with reports.',
      ],
    },
    {
      id: 'sifrovani',
      title: '3. AES-256-GCM content encryption',
      paragraphs: [
        'The subject, report text and all follow-up messages are encrypted with AES-256-GCM using a random initialisation vector for each message before storage. The key is kept separately from the database, only in the server configuration, so content cannot be read even from a database backup.',
        'The secret code you use to return to the anonymous chat is stored only as a one-way hash with a secret "pepper". If you lose the code, nobody – not even administrators – can recover it.',
      ],
    },
    {
      id: 'kdo',
      title: '4. Who reads your report',
      paragraphs: [
        'Content is visible only to at most two designated persons appointed by the board, who are bound by confidentiality. We usually respond within 48 hours. Reports are handled confidentially and we will not try to identify you without your explicit consent (sharing a contact in the chat).',
      ],
    },
    {
      id: 'meze',
      title: '5. Limits of anonymity and legal obligations',
      list: [
        'Anonymity may be compromised by what you write yourself (names, description of the situation, writing style). Include only what is needed to resolve the matter.',
        'The trust box is not an emergency line. In immediate danger call 112 or 158.',
        'The law requires certain serious crimes to be reported (Sections 367 and 368 of the Czech Criminal Code). If a report gives rise to such a duty, the designated persons will fulfil it; they can only pass on the content, as we do not know your identity.',
        'The association’s trust box is not an internal whistleblowing system under Act No. 171/2023 Coll. and does not replace university channels (e.g. the CZU ombudsperson).',
        'You may ask for your report to be deleted via the chat at any time; closed reports are deleted by the designated persons no later than 1 year after closure.',
      ],
    },
    {
      id: 'spravce',
      title: '6. Controller and your rights',
      paragraphs: [
        `The controller is ${E.name}, company ID ${E.ico}, ${E.address}, Czech Republic. The legal basis is the association’s legitimate interest in a safe environment (Art. 6(1)(f) GDPR). As a report cannot be linked to a specific person, you exercise data subject rights through the anonymous chat using your secret code. Further information is in the Privacy Policy.`,
      ],
    },
  ],
};

const DOCS: Record<LegalDocumentId, Record<LegalLang, LegalDocument>> = {
  privacy: { cs: privacyCs, en: privacyEn },
  terms: { cs: termsCs, en: termsEn },
  shop: { cs: shopCs, en: shopEn },
  trustbox: { cs: trustboxCs, en: trustboxEn },
};

export function getLegalDocument(id: LegalDocumentId, lang: string): LegalDocument {
  return DOCS[id][lang === 'en' ? 'en' : 'cs'];
}

export const LEGAL_DOCUMENT_IDS = Object.keys(DOCS) as LegalDocumentId[];
