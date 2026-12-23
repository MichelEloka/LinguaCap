package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.ClassStore.ClassRow;
import org.linguacap.tracking.ClassmateRules.Link;
import org.linguacap.tracking.ClassmateRules.Profile;
import org.linguacap.tracking.ClassmateRules.Rank;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.RankRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Profil d'un camarade (EVO-151) : camarades d'école ou de classe seulement, réservé aux élèves, rang retrouvé dans un
 * classement, et rien d'autre que l'identité, les liens et les défis pour un élève retiré du classement.
 */
class ClassmateRulesTest {
    private static final UUID ME = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID MATE = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID SCHOOL = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID OTHER_SCHOOL = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final UUID CLASS = UUID.fromString("55555555-5555-4555-8555-555555555555");
    private static final OffsetDateTime SINCE = OffsetDateTime.parse("2026-12-01T09:00:00Z");

    private static SchoolRow school(String status) {
        return new SchoolRow(SCHOOL, "École des Tilleuls", status, UUID.randomUUID(), true, true, true);
    }

    private static MemberRow member(UUID school, UUID profile, String role, String status) {
        return new MemberRow(school, profile, role, status);
    }

    private static ClassRow clazz(UUID school, String status) {
        return new ClassRow(CLASS, "B1 du soir", school, UUID.randomUUID(), "group", "B1", status);
    }

    private static ClassMemberRow inClass(UUID profile, String role) {
        return new ClassMemberRow(CLASS, profile, role, SINCE);
    }

    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void leProfilEstReserveAuxEleves() {
        assertEquals(403, status(() -> ClassmateRules.requireLearner(new Caller(ME, "teacher", false))));
        assertEquals(403, status(() -> ClassmateRules.requireLearner(new Caller(ME, "admin", false))));
        assertDoesNotThrow(() -> ClassmateRules.requireLearner(new Caller(ME, "learner", false)));
    }

    @Test
    void deuxElevesActifsDUneMemeEcoleActiveSontCamarades() {
        SchoolRow active = school("active");
        assertSame(active, ClassmateRules.sharedSchool(member(SCHOOL, ME, "learner", "active"),
                member(SCHOOL, MATE, "learner", "active"), active));
        assertNull(ClassmateRules.sharedSchool(member(SCHOOL, ME, "learner", "active"),
                member(SCHOOL, MATE, "learner", "pending"), active));
        assertNull(ClassmateRules.sharedSchool(member(SCHOOL, ME, "learner", "active"),
                member(SCHOOL, MATE, "teacher", "active"), active));
        assertNull(ClassmateRules.sharedSchool(member(SCHOOL, ME, "learner", "active"),
                member(OTHER_SCHOOL, MATE, "learner", "active"), active));
        assertNull(ClassmateRules.sharedSchool(member(SCHOOL, ME, "learner", "active"),
                member(SCHOOL, MATE, "learner", "active"), school("suspended")));
        assertNull(ClassmateRules.sharedSchool(null, member(SCHOOL, MATE, "learner", "active"), active));
    }

    @Test
    void deuxElevesDUneMemeClasseActiveSontCamarades() {
        assertTrue(ClassmateRules.sharedClass(clazz(null, "active"), inClass(ME, "learner"), inClass(MATE, "learner"), null));
        assertTrue(ClassmateRules.sharedClass(clazz(SCHOOL, "active"), inClass(ME, "learner"), inClass(MATE, "learner"),
                school("active")));
        assertFalse(ClassmateRules.sharedClass(clazz(SCHOOL, "active"), inClass(ME, "learner"), inClass(MATE, "learner"),
                school("suspended")));
        assertFalse(ClassmateRules.sharedClass(clazz(null, "archived"), inClass(ME, "learner"), inClass(MATE, "learner"),
                null));
        assertFalse(ClassmateRules.sharedClass(clazz(null, "active"), inClass(ME, "learner"), inClass(MATE, "teacher"),
                null));
        assertFalse(ClassmateRules.sharedClass(clazz(null, "active"), inClass(ME, "learner"), null, null));
    }

    @Test
    void horsDeLEcoleEtDesClassesLeProfilEstIntrouvableMaisSoiToujoursVisible() {
        assertEquals(404, status(() -> ClassmateRules.requireLink(ME, MATE, new Link(null, List.of()))));
        assertEquals(404, status(() -> ClassmateRules.requireLink(ME, MATE, null)));
        assertDoesNotThrow(() -> ClassmateRules.requireLink(ME, ME, new Link(null, List.of())));
        assertDoesNotThrow(() -> ClassmateRules.requireLink(ME, MATE, new Link(null, List.of(clazz(null, "active")))));
    }

    @Test
    void leRangEstCeluiDuClassementExAequoComprisEtNullSiLEleveNYFigurePas() {
        List<RankRow> rows = List.of(new RankRow(1, ME, "Nora B.", null, 40, true),
                new RankRow(1, MATE, "Chloé M.", null, 40, false), new RankRow(3, UUID.randomUUID(), "Yanis K.", null, 12,
                        false));
        assertEquals(new Rank("school", SCHOOL, "École des Tilleuls", "B1", 1, 3),
                ClassmateRules.rank("school", SCHOOL, "École des Tilleuls", "B1", rows, MATE));
        assertNull(ClassmateRules.rank("school", SCHOOL, "École des Tilleuls", "B1", rows, UUID.randomUUID()));
    }

    @Test
    void lesClassesCommunesGardentLOrdreDesMiennes() {
        ClassRow first = new ClassRow(UUID.randomUUID(), "A", null, ME, "group", "A2", "active");
        ClassRow second = new ClassRow(UUID.randomUUID(), "B", null, ME, "group", "B1", "active");
        ClassRow third = new ClassRow(UUID.randomUUID(), "C", null, ME, "group", "B1", "active");
        assertEquals(List.of(second.id(), third.id()),
                ClassmateRules.commonClassIds(List.of(first, second, third), List.of(third, second)));
    }

    private static LearningClassmates.Summary summary() {
        return new LearningClassmates.Summary(new LearningClassmates.Streak(4, 9),
                List.of(new LearningClassmates.GameBest("articles", 210, 180)),
                new LearningClassmates.Challenges(3, 1, 1, 0, 0, 1, List.of()));
    }

    @Test
    void unCamaradeVisibleMontreSesChiffresEnPrenomEtInitiale() {
        Link link = new Link(school("active"), List.of(clazz(SCHOOL, "active")));
        LearningProgress.Progress progress = new LearningProgress.Progress(MATE, "B1", "A2", 12, 40, 30, "A2");
        List<Rank> ranks = List.of(new Rank("school", SCHOOL, "École des Tilleuls", "B1", 2, 8));
        Profile profile = ClassmateRules.profile(MATE, "Chloé Martin", "https://photo", false, false, link, progress, 46,
                "2026-12-21T23:00:00Z", ranks, summary(), true);
        assertEquals("Chloé M.", profile.name());
        assertEquals("B1", profile.level().targetLevel());
        assertEquals(30, profile.level().progressPercent());
        assertEquals(12, profile.level().sessionsDone());
        assertEquals(46, profile.week().points());
        assertEquals(ranks, profile.ranks());
        assertEquals(4, profile.streak().current());
        assertEquals(1, profile.games().size());
        assertEquals(3, profile.challenges().total());
        assertEquals("École des Tilleuls", profile.school().name());
        assertEquals(1, profile.classes().size());
        assertTrue(profile.canMessage());
        assertTrue(profile.canChallenge());
    }

    @Test
    void unEleveRetireDuClassementNeMontreNiPointsNiRangNiScores() {
        Link link = new Link(school("active"), List.of());
        Profile profile = ClassmateRules.profile(MATE, "Chloé Martin", null, false, true, link, null, 0, null, List.of(),
                summary(), false);
        assertTrue(profile.hidden());
        assertNull(profile.level());
        assertNull(profile.week());
        assertTrue(profile.ranks().isEmpty());
        assertNull(profile.streak());
        assertTrue(profile.games().isEmpty());
        assertEquals(3, profile.challenges().total());
        assertTrue(profile.canChallenge());
        assertEquals("Chloé M.", profile.name());
    }

    @Test
    void sonPropreProfilEstCompletSansMessageNiDefiNiBilan() {
        LearningProgress.Progress progress = new LearningProgress.Progress(ME, "B1", "A2", 3, 40, 8, "A2");
        Profile profile = ClassmateRules.profile(ME, "Nora Benali", null, true, true, new Link(null, List.of()), progress, 12,
                "2026-12-21T23:00:00Z", List.of(), summary(), true);
        assertTrue(profile.me());
        assertEquals("Nora Benali", profile.name());
        assertEquals(12, profile.week().points());
        assertFalse(profile.canMessage());
        assertFalse(profile.canChallenge());
        assertNull(profile.challenges());
    }
}
