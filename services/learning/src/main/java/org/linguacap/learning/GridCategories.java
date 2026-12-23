package org.linguacap.learning;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Colonnes de Stadt, Land, Fluss (EVO-159) : thèmes des cours LinguaKlar publiés (A1 à B2), chacun avec les noms du
 * lexique des cours qui s'y rangent (article compris). Les listes ne font que trier : un mot ne compte que s'il est dans
 * le réservoir d'un cours publié du niveau ou d'un niveau d'avant, avec le même article (GridCategoriesTest vérifie
 * chaque mot dans les fichiers des cours). Une colonne n'est proposée qu'avec {@link #MIN_WORDS} mots au moins jusqu'au
 * niveau. Les villes, pays et fleuves du jeu d'origine ne sont pas dans les cours : les colonnes suivent leurs thèmes.
 */
final class GridCategories {
    /** Mots du cours au moins, jusqu'au niveau, pour qu'une colonne soit proposée. */
    static final int MIN_WORDS = 8;

    /** Colonne : identifiant, libellés allemand, français et anglais, noms du cours (« die Kartoffel »). */
    record Category(String id, String german, String french, String english, Set<String> members) {
        Category(String id, String german, String french, String english, String... members) {
            this(id, german, french, english, new LinkedHashSet<>(List.of(members)));
        }
    }

    private GridCategories() {}

    static final List<Category> ALL = List.of(
            new Category("food", "Essen und Trinken", "Manger et boire", "Food and drink",
                    "der Käse", "das Wasser", "der Kaffee", "der Tee", "die Milch", "das Brot", "das Brötchen", "das Ei",
                    "der Apfel", "die Kartoffel", "die Tomate", "das Obst", "das Gemüse", "das Fleisch", "der Fisch",
                    "die Nudel", "der Kuchen", "der Saft", "die Suppe", "die Butter", "das Käsebrot", "das Frühstück",
                    "das Mittagessen", "das Abendessen", "der Apfelsaft"),
            new Category("home", "Wohnung und Möbel", "Logement et meubles", "Home and furniture",
                    "das Haus", "der Tisch", "der Schreibtisch", "der Stuhl", "die Lampe", "das Sofa", "die Tür",
                    "das Fenster", "die Wohnung", "das Zimmer", "die Küche", "das Bad", "der Balkon", "das Bett",
                    "die Miete", "das Wohnzimmer", "der Flur", "der Keller", "der Schrank", "das Regal", "der Teppich",
                    "der Spiegel", "der Sessel", "die Wand", "die Decke", "der Wasserhahn", "der Heizkörper",
                    "die Heizung", "die Klingel", "die Etage", "der Schlüssel", "der Eingang", "der Aufzug", "die Treppe",
                    "der Hof", "die Nebenkosten", "die Kaution", "die Wohngemeinschaft", "das Treppenhaus",
                    "der Fahrradkeller", "der Mietvertrag", "die Hausordnung", "der Altbau", "das Erdgeschoss",
                    "die Eigentumswohnung", "die Kaltmiete"),
            new Category("city", "In der Stadt", "En ville", "In town",
                    "der Bahnhof", "die Straße", "der Park", "die Stadt", "das Dorf", "der Laden", "der Buchladen",
                    "das Kino", "die Apotheke", "der Supermarkt", "die Haltestelle", "die Ampel", "die Bäckerei",
                    "die Ecke", "der Weg", "die Bibliothek", "das Schwimmbad", "die Schule", "die Brücke",
                    "die Kreuzung", "der Turm", "das Denkmal", "das Krankenhaus", "das Bürgerhaus",
                    "der Weihnachtsmarkt", "die Gedenkstätte", "die Sehenswürdigkeit", "die Station", "die Werkstatt",
                    "die Mauer", "das Tor", "der Stadtteil", "der Radweg", "die Baustelle", "das Bürgeramt",
                    "der Gemeinschaftsgarten", "die Gegend"),
            new Category("travel", "Verkehr und Reisen", "Transports et voyages", "Transport and travel",
                    "der Zug", "der Bus", "das Fahrrad", "die Straßenbahn", "die Fahrkarte", "das Gleis", "die Abfahrt",
                    "die Ankunft", "die Linie", "die Richtung", "der Bahnhof", "die Haltestelle", "das Flugzeug",
                    "der Koffer", "der Rucksack", "das Gepäck", "der Reisepass", "der Urlaub", "der Anschluss",
                    "die Verbindung", "der Fahrplan", "der Schalter", "der Bahnsteig", "die U-Bahn", "die S-Bahn",
                    "die Jugendherberge", "die Ferienwohnung", "das Einzelzimmer", "das Doppelzimmer", "die Verspätung",
                    "der Umweg", "der Ersatzbus", "die Strecke", "die Monatskarte", "die Durchsage", "die Störung",
                    "die Fahrgemeinschaft", "das Lastenrad", "der Schienenersatzverkehr", "der Ausfall", "die Anbindung"),
            new Category("people", "Familie und Leute", "Famille et entourage", "Family and people",
                    "der Vater", "die Mutter", "die Eltern", "der Bruder", "die Schwester", "die Geschwister", "der Sohn",
                    "die Tochter", "das Kind", "die Großeltern", "der Onkel", "die Tante", "die Familie", "der Student",
                    "die Großmutter", "der Nachbar", "der Kollege", "der Kumpel", "der Bekannte", "der Mitbewohner",
                    "der Vermieter", "der Teilnehmer", "der Kunde", "der Chef", "der Mieter", "der Bewohner",
                    "das Mitglied", "der Hausmeister", "der Praktikant", "der Pendler", "der Laie", "der Eigentümer",
                    "der Verbraucher", "der Quereinsteiger", "das Gegenüber"),
            new Category("body", "Körper und Gesundheit", "Corps et santé", "Body and health",
                    "der Kopf", "der Hals", "der Bauch", "der Schmerz", "die Kopfschmerzen", "die Halsschmerzen",
                    "der Husten", "die Praxis", "die Apotheke", "der Arzt", "der Rücken", "der Zahn", "das Ohr",
                    "die Hand", "das Bein", "das Knie", "der Fuß", "die Schulter", "das Haar", "das Fieber",
                    "die Erkältung", "die Versichertenkarte", "das Rezept", "das Medikament", "die Tablette",
                    "das Krankenhaus", "die Krankschreibung", "die Beschwerden", "die Nebenwirkung", "die Vorsorge",
                    "die Sprechstunde", "das Immunsystem", "die Bewegung", "die Notaufnahme", "die Packungsbeilage",
                    "die Dosierung", "die Gegenanzeige", "die Krankenversicherung", "die Erschöpfung", "der Schlafmangel",
                    "die Erholung"),
            new Category("clothes", "Kleidung und Aussehen", "Vêtements et apparence", "Clothes and looks",
                    "die Kleidung", "die Hose", "der Rock", "das Kleid", "das Hemd", "die Jacke", "der Mantel",
                    "der Pullover", "der Schuh", "die Größe", "der Ärmel", "die Brille", "der Bart", "das Haar",
                    "die Tasche", "der Rucksack", "das Aussehen", "die Uhr"),
            new Category("school", "Schule und Lernen", "École et études", "School and learning",
                    "die Schule", "das Buch", "der Kurs", "der Deutschkurs", "der Student", "der Kuli", "der Bleistift",
                    "die Tafel", "das Heft", "das Wörterbuch", "die Hausaufgabe", "die Bibliothek", "der Raum",
                    "der Stift", "die Uni", "das Alphabet", "der Buchstabe", "die Sprache", "die Gruppe",
                    "die Grundschule", "das Gymnasium", "das Abitur", "die Note", "das Fach", "der Kursleiter",
                    "das Zeugnis", "die Berufsschule", "die Raumnummer", "die Ausbildung", "die Weiterbildung",
                    "die Kursgebühr", "die Anmeldefrist", "das Zertifikat", "die Teilnahmebestätigung",
                    "der Präsenzkurs", "der Onlinekurs", "die Lerngruppe", "der Bildungsurlaub", "der Abschluss",
                    "das Studium", "die Hochschule", "der Studiengang", "die Zulassung", "die Studiengebühr",
                    "der Studienabbruch", "das Referat", "die Schulpflicht", "die Lernzeit", "die Muttersprache",
                    "die Umschulung"),
            new Category("time", "Zeit und Kalender", "Le temps et le calendrier", "Time and calendar",
                    "die Zeit", "das Jahr", "die Woche", "der Montag", "das Wochenende", "der Dienstag", "der Morgen",
                    "der Nachmittag", "der Abend", "die Nacht", "das Viertel", "der Samstag", "der Monat", "das Datum",
                    "der Mai", "die Uhr", "die Viertelstunde", "der Feiertag", "der Feierabend", "die Ruhezeit",
                    "die Nachtruhe", "die Frist", "die Probezeit", "die Kernarbeitszeit", "die Viertagewoche",
                    "die Auszeit", "der Rhythmus"),
            new Category("nature", "Natur und Wetter", "Nature et météo", "Nature and weather",
                    "das Wetter", "die Sonne", "das Wasser", "das Meer", "der Berg", "das Gewitter", "der Regen",
                    "der Fluss", "die Umwelt"),
            new Category("leisure", "Freizeit und Feste", "Loisirs et fêtes", "Leisure and celebrations",
                    "der Sport", "das Kino", "die Freizeit", "das Hobby", "das Schwimmbad", "der Spaß", "die Party",
                    "das Fest", "der Geburtstag", "das Geschenk", "die Einladung", "der Urlaub", "der Spaziergang",
                    "der Verein", "die Ausstellung", "der Weihnachtsmarkt", "das Nachbarschaftsfest", "die Tradition",
                    "der Feiertag", "die Sehenswürdigkeit", "das Hoffest", "das Treffen", "das Zelt", "der Brauch",
                    "die Veranstaltung"),
            new Category("work", "Arbeit und Beruf", "Travail et métiers", "Work and jobs",
                    "der Beruf", "die Arbeit", "der Job", "die Firma", "der Verkäufer", "der Fahrer", "der Arzt",
                    "der Koch", "der Techniker", "der Chef", "der Kollege", "die Werkstatt", "die Stelle",
                    "die Stellenanzeige", "die Bewerbung", "der Lebenslauf", "das Zeugnis", "das Vorstellungsgespräch",
                    "die Erfahrung", "die Ausbildung", "der Betrieb", "das Praktikum", "das Gehalt", "die Schicht",
                    "der Feierabend", "die Besprechung", "der Ausbilder", "der Kunde", "das Team",
                    "die Berufserfahrung", "die Probezeit", "der Arbeitgeber", "die Aufgabe", "die Einarbeitung",
                    "der Praktikant", "die Arbeitswelt", "das Homeoffice", "der Betriebsrat", "die Geschäftsleitung",
                    "die Routinetätigkeit", "der Fachkräftemangel", "die Kernarbeitszeit", "die Viertagewoche",
                    "die Präsenzpflicht", "die Fachkraft", "der Schichtdienst", "die Umschulung", "der Quereinsteiger",
                    "die Arbeitssprache"),
            new Category("shopping", "Einkaufen und Geld", "Achats et argent", "Shopping and money",
                    "der Preis", "der Euro", "die Karte", "das Angebot", "der Laden", "der Supermarkt", "das Kilo",
                    "die Flasche", "die Rechnung", "das Stück", "der Kassenbon", "die Kasse", "der Gutschein",
                    "das Paket", "die Briefmarke", "das Konto", "das Bargeld", "der Umtausch", "die Ware", "das Modell",
                    "die Lieferung", "das Lager", "die Reklamation", "die Garantie", "die Gewährleistung",
                    "die Rückerstattung", "der Kaufpreis", "die Bestellnummer", "der Mangel", "der Kundenservice",
                    "das Rücksendeetikett", "die Ermäßigung", "die Anzahlung", "die Verpackung", "der Verbraucher",
                    "das Siegel", "der Hersteller", "die Kaufentscheidung", "die Lebensdauer", "das Widerrufsrecht",
                    "die Kulanz", "die Mindestlaufzeit", "die Kündigungsfrist", "die Selbstbeteiligung", "die Werbung"),
            new Category("papers", "Formulare und Ämter", "Formulaires et démarches", "Forms and paperwork",
                    "der Name", "der Vorname", "der Nachname", "die Adresse", "die Postleitzahl", "die E-Mail-Adresse",
                    "die Telefonnummer", "die Handynummer", "die Nummer", "das Alter", "die Anmeldung", "die Herkunft",
                    "der Wohnort", "das Formular", "der Antrag", "das Pflichtfeld", "die Hausnummer",
                    "der Adressnachweis", "die Unterlagen", "die Datei", "die Bestätigung", "die Unterschrift",
                    "der Ausweis", "der Reisepass", "die Versichertenkarte", "die Behörde", "das Bürgeramt",
                    "das Führungszeugnis", "die Frist", "der Mietvertrag", "die Genehmigung", "die Bekanntmachung",
                    "die Einwilligung", "die Zulassung"),
            new Category("media", "Medien und Nachrichten", "Médias et informations", "Media and news",
                    "das Handy", "die Nachricht", "die Datei", "der Anhang", "die Quelle", "die Meldung", "das Gerücht",
                    "die Mitteilung", "die Tatsache", "der Artikel", "der Beitrag", "die Schlagzeile",
                    "die Falschmeldung", "das Abonnement", "die Pressestelle", "die Durchsage", "der Algorithmus",
                    "der Faktencheck", "die Medienbildung", "der Datenschutz", "die Werbung", "die Meinungsfreiheit",
                    "die Zensur", "der Klarname", "die Anonymität", "die Redaktion", "der Forumsbeitrag",
                    "die Richtigstellung"),
            new Category("environment", "Umwelt und Energie", "Environnement et énergie", "Environment and energy",
                    "die Umwelt", "der Müll", "die Biotonne", "das Altpapier", "das Pfand", "die Mehrwegflasche",
                    "der Radweg", "der Verbrauch", "die Verpackung", "das Lastenrad", "der Restmüll",
                    "die Mülltrennung", "die Mülltonne", "der Gemeinschaftsgarten", "der Klimawandel",
                    "die Energiewende", "die Wärmepumpe", "das Windrad", "der Ausstoß", "der Hitzeschutz"),
            new Category("society", "Gesellschaft und Politik", "Société et vie publique", "Society and politics",
                    "der Verein", "die Bürgerinitiative", "der Stadtteilrat", "das Ehrenamt", "der Mitgliedsbeitrag",
                    "die Behörde", "das Bürgeramt", "die Pflicht", "der Freiwilligendienst", "die Verantwortung",
                    "das Mitglied", "der Bürgerrat", "das Losverfahren", "die Wahlbeteiligung", "die Stimme",
                    "die Petition", "der Stadtrat", "die Mehrheit", "die Politikverdrossenheit", "das Protokoll",
                    "der Tagesordnungspunkt", "die Enthaltung", "die Wahlpflicht", "das Wahlalter",
                    "die Bürgerbeteiligung", "die Genossenschaft", "die Chancengleichheit", "die Maßnahme"),
            new Category("culture", "Kultur und Bühne", "Culture et spectacles", "Culture and shows",
                    "das Kino", "die Ausstellung", "die Tradition", "die Aufführung", "die Vorstellung",
                    "die Veranstaltung", "die Führung", "das Theaterstück", "die Bühne", "das Publikum", "der Eintritt",
                    "der Veranstaltungskalender", "die Kritik", "die Probe", "der Brauch", "die Verfilmung",
                    "die Vorlage", "die Handlung", "die Hauptfigur", "die Perspektive", "die Rezension",
                    "die Leinwand", "die Hauptrolle", "das Debüt", "das Drehbuch", "die Kameraarbeit", "der Untertitel"),
            new Category("science", "Wissenschaft und Forschung", "Sciences et recherche", "Science and research",
                    "die Forschung", "die Studie", "die Untersuchung", "das Ergebnis", "die Erkenntnis",
                    "die Stichprobe", "der Zusammenhang", "die Kontrollgruppe", "die Fachzeitschrift", "der Laie",
                    "die Bürgerwissenschaft", "die Erfindung", "der Bericht", "der Vortrag", "der Referent",
                    "die Innovation", "der Fachbegriff", "das Gutachten", "der Algorithmus"),
            new Category("relations", "Beziehungen und Gespräche", "Relations et échanges", "Relationships and conversations",
                    "die Freundschaft", "die Meinung", "das Vertrauen", "der Streit", "das Missverständnis",
                    "die Beziehung", "der Rat", "der Vorschlag", "der Kompromiss", "der Gegenvorschlag", "der Einwand",
                    "die Rückmeldung", "der Grund", "der Konflikt", "die Mediation", "die Ich-Botschaft",
                    "die Sichtweise", "das Bedürfnis", "die Vereinbarung", "das Anliegen", "die Empfehlung"));

    /** Colonne d'un identifiant, ou null. */
    static Category of(String id) {
        return ALL.stream().filter(category -> category.id().equals(id)).findFirst().orElse(null);
    }
}
