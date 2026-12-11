/** Jednoduchá konfigurace sekce pro uchazeče – texty i kontakty se upravují tady. */
export const APPLICANTS_CONFIG = {
  openDayUrl: 'https://www.czu.cz/',
  ambassadors: [] as { name: string; role: string; contact: string }[],
  reasons: [
    { cs: 'Moderní obory na pomezí techniky, informatiky a zemědělství.', en: 'Modern programmes at the crossroads of technology, IT and agriculture.' },
    { cs: 'Kampus v Praze-Suchdole s menzou, koleje a zelení kolem dokola.', en: 'A campus in Prague-Suchdol with a canteen, dorms and greenery all around.' },
    { cs: 'Malé ročníky, osobní přístup vyučujících a praxe už během studia.', en: 'Small year groups, personal approach from teachers and hands-on practice from the start.' },
    { cs: 'Aktivní studentský spolek Pupen – akce, projekty a pomoc prvákům.', en: 'An active student association, Pupen – events, projects and help for freshmen.' },
  ],
  steps: [
    { cs: 'Podání přihlášky a zaplacení poplatku.', en: 'Submit the application and pay the fee.' },
    { cs: 'Přijímací řízení podle zvoleného oboru (test, případně pohovor).', en: 'Admission procedure depending on the programme (test, possibly an interview).' },
    { cs: 'Zápis, ubytování na kolejích a seznámení s kampusem.', en: 'Enrolment, dorm accommodation and getting to know the campus.' },
    { cs: 'Studium v semestrech: přednášky, cvičení, zkouškové období.', en: 'Studies in semesters: lectures, seminars, exam period.' },
  ],
};
