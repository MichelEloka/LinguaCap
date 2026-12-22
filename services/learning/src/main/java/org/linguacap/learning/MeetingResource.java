package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.LearnerAccess.Viewer;
import org.linguacap.learning.MeetingRules.Party;
import org.linguacap.learning.MeetingRules.Terms;
import org.linguacap.learning.MeetingStore.MeetingRow;
import org.linguacap.learning.MeetingStore.Proposal;
import org.linguacap.learning.MeetingStore.SeriesRow;

/**
 * Rencontres en ligne prof-élève (EVO-137) : recommandées (au moins une par semaine de préférence), jamais obligatoires.
 * L'élève et son professeur référent sont les deux parties : l'un propose une première rencontre et une fréquence,
 * l'autre accepte ou propose autre chose ; chacun déplace ou annule une rencontre (motif facultatif), suspend, reprend
 * ou arrête la série ; le professeur donne le lien de visio (série ou rencontre) et note la présence et un court compte
 * rendu. Un professeur de l'école de l'élève et l'administration lisent seulement. L'autre partie est prévenue par les
 * avis de Suivi (événements {@code learning.meeting_*}, jamais de texte).
 * <p>
 * Changement de professeur ou fin de l'accompagnement : la série en vigueur s'arrête dès la lecture suivante (le
 * référent lu chez Identités n'est plus celui de la série), rencontres à venir effacées.
 * <p>
 * EVO-143 : {@code GET /learning/meetings/to-plan} liste au professeur ses élèves sans rencontre prévue dans les sept
 * prochains jours (bandeau de l'accueil, avis hebdomadaire de Suivi).
 */
@Path("/v1/learning")
@Produces(MediaType.APPLICATION_JSON)
public class MeetingResource {
    /** Rencontres passées servies (les plus récentes). */
    static final int PAST = 20;

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject IdentityClient identities;
    @Inject MeetingStore store;
    @Inject StaffNames staffNames;

    // --- Lectures ---------------------------------------------------------------------------------------------------------

    /** Rencontres d'un élève : la sienne, ou celle d'un élève consulté par son équipe (lecture seule hors référent). */
    @GET
    @Path("/meetings")
    public LearnerMeetings learner(@QueryParam("learnerId") String learnerId) {
        UUID callerId = actor.id();
        Viewer viewer = access.viewer(callerId, access.resolve(callerId, learnerId));
        OffsetDateTime now = OffsetDateTime.now();
        reconcile(viewer, now);
        return view(viewer, now);
    }

    /**
     * Agenda du professeur : chaque élève dont il est le référent, avec sa série, ses rencontres à venir (huit semaines)
     * et les rencontres passées dont la présence n'est pas notée (30 jours). Réservé aux professeurs.
     */
    @GET
    @Path("/meetings/agenda")
    public MeetingAgenda agenda() {
        UUID callerId = actor.id();
        if (!"teacher".equals(access.role(callerId))) {
            throw HttpError.forbidden("L’agenda des rencontres est réservé aux professeurs.");
        }
        Map<UUID, String> names = referred(callerId);
        OffsetDateTime now = OffsetDateTime.now();
        Map<UUID, SeriesRow> series = liveSeries(callerId, names, now, "meeting agenda");
        List<MeetingRow> meetings = store.read("meeting agenda", connection -> MeetingStore.ofTeacher(connection, callerId,
                names.keySet(), now.minusDays(MeetingRules.REPORT_DAYS), now.plusDays(MeetingRules.HORIZON_DAYS + 7L)));
        List<AgendaItem> items = new ArrayList<>();
        for (Map.Entry<UUID, String> learner : names.entrySet()) {
            SeriesRow row = series.get(learner.getKey());
            Map<UUID, SeriesRow> byId = row == null ? Map.of() : Map.of(row.id(), row);
            List<MeetingView> upcoming = new ArrayList<>();
            List<MeetingView> toReport = new ArrayList<>();
            for (MeetingRow meeting : meetings) {
                if (!meeting.learnerId().equals(learner.getKey())) continue;
                SeriesRow of = byId.get(meeting.seriesId());
                if (meeting.endsAt().isAfter(now)) {
                    if (of != null) upcoming.add(meetingView(meeting, of, Party.TEACHER, now));
                } else if (MeetingRules.PLANNED.equals(meeting.status())) {
                    toReport.add(meetingView(meeting, of, Party.TEACHER, now));
                }
            }
            items.add(new AgendaItem(learner.getKey(), learner.getValue(),
                    row == null ? null : seriesView(row, Party.TEACHER, true, now), upcoming, toReport));
        }
        return new MeetingAgenda(items, now.toString());
    }

    /**
     * EVO-143 : élèves accompagnés par le professeur (il est leur référent) qui n'ont aucune rencontre en visio prévue
     * (état planned) dans les sept prochains jours, avec l'état de leurs rencontres et la prochaine prévue au-delà.
     * Lu par le bandeau permanent de l'accueil du professeur et, pour son compte, par le traitement de Suivi (avis du
     * lundi). Réservé aux professeurs (403 sinon) ; les rencontres sont recommandées, jamais obligatoires.
     */
    @GET
    @Path("/meetings/to-plan")
    public MeetingsToPlan toPlan() {
        UUID callerId = actor.id();
        if (!"teacher".equals(access.role(callerId))) {
            throw HttpError.forbidden("Le rappel des rencontres est réservé aux professeurs.");
        }
        Map<UUID, String> names = referred(callerId);
        OffsetDateTime now = OffsetDateTime.now();
        Map<UUID, SeriesRow> series = liveSeries(callerId, names, now, "meetings to plan");
        // Une rencontre commencée il y a moins d'une heure (60 minutes au plus) peut être en cours.
        List<MeetingRow> meetings = store.read("meetings to plan", connection -> MeetingStore.ofTeacher(connection, callerId,
                names.keySet(), now.minusHours(1), now.plusDays(MeetingRules.HORIZON_DAYS + 7L)));
        return new MeetingsToPlan(toPlan(names, series, meetings, now), names.size(), MeetingRules.PLAN_AHEAD_DAYS,
                MeetingRules.planHorizon(now).toString(), now.toString());
    }

    /**
     * EVO-153 : rencontres d'une période pour le calendrier (jours de Paris, from et to inclus, 62 jours au plus), tous
     * états confondus : celles de l'élève (toutes ses séries), ou celles du professeur avec chaque élève dont il est le
     * référent (même règle que l'agenda). Les rencontres régulières d'une série en cours qui ne sont pas encore créées
     * (au-delà des huit semaines) sont annoncées à part (projected), sans lien ni action. Réservé aux élèves et aux
     * professeurs (403 sinon) ; 400 pour une période illisible, à l'envers ou trop longue.
     */
    @GET
    @Path("/meetings/calendar")
    public MeetingCalendar calendar(@QueryParam("from") String from, @QueryParam("to") String to) {
        UUID callerId = actor.id();
        String role = access.role(callerId);
        if (!"learner".equals(role) && !"teacher".equals(role)) {
            throw HttpError.forbidden("Le calendrier des rencontres est réservé aux élèves et aux professeurs.");
        }
        MeetingRules.CalendarRange range = MeetingRules.checkCalendarRange(from, to);
        OffsetDateTime now = OffsetDateTime.now();
        return "teacher".equals(role) ? teacherCalendar(callerId, range, now) : learnerCalendar(callerId, range, now);
    }

    /** Calendrier de l'élève : ses rencontres de la période ; le nom de son professeur référent actuel. */
    private MeetingCalendar learnerCalendar(UUID callerId, MeetingRules.CalendarRange range, OffsetDateTime now) {
        Viewer viewer = access.viewer(callerId, callerId);
        reconcile(viewer, now);
        Party party = partyOrNull(viewer);
        record Read(SeriesRow series, List<MeetingRow> meetings) {}
        Read read = store.read("meeting calendar", connection -> new Read(MeetingStore.live(connection, callerId),
                MeetingStore.ofLearner(connection, callerId, range.start())));
        SeriesRow live = read.series();
        String teacherName = viewer.teacherId() == null ? null : staffNames.resolver(viewer).name(viewer.teacherId());
        List<CalendarMeeting> meetings = new ArrayList<>();
        for (MeetingRow meeting : read.meetings()) {
            if (!range.contains(meeting.startsAt())) continue;
            SeriesRow of = live != null && live.id().equals(meeting.seriesId()) ? live : null;
            String name = meeting.teacherId().equals(viewer.teacherId()) ? teacherName : null;
            meetings.add(new CalendarMeeting(meeting.learnerId(), meeting.teacherId(), name, meetingView(meeting, of, party, now)));
        }
        List<ProjectedMeeting> projected = live != null && live.teacherId().equals(viewer.teacherId())
                ? projections(live, teacherName, range, now) : List.of();
        return new MeetingCalendar(range.from().toString(), range.to().toString(), MeetingRules.ZONE.getId(), meetings,
                projected, now.toString());
    }

    /** Calendrier du professeur : ses rencontres de la période avec chaque élève dont il est le référent, avec son nom. */
    private MeetingCalendar teacherCalendar(UUID callerId, MeetingRules.CalendarRange range, OffsetDateTime now) {
        Map<UUID, String> names = referred(callerId);
        Map<UUID, SeriesRow> series = liveSeries(callerId, names, now, "meeting calendar");
        List<MeetingRow> rows = store.read("meeting calendar", connection -> MeetingStore.ofTeacher(connection, callerId,
                names.keySet(), range.start(), range.end()));
        Map<UUID, SeriesRow> byId = new LinkedHashMap<>();
        for (SeriesRow row : series.values()) byId.put(row.id(), row);
        List<CalendarMeeting> meetings = new ArrayList<>();
        for (MeetingRow meeting : rows) {
            meetings.add(new CalendarMeeting(meeting.learnerId(), meeting.teacherId(), names.get(meeting.learnerId()),
                    meetingView(meeting, byId.get(meeting.seriesId()), Party.TEACHER, now)));
        }
        List<ProjectedMeeting> projected = new ArrayList<>();
        for (SeriesRow row : series.values()) projected.addAll(projections(row, names.get(row.learnerId()), range, now));
        projected.sort(Comparator.comparing(item -> OffsetDateTime.parse(item.startsAt()).toInstant()));
        return new MeetingCalendar(range.from().toString(), range.to().toString(), MeetingRules.ZONE.getId(), meetings,
                projected, now.toString());
    }

    /** Rencontres régulières pas encore créées d'une série en cours (règle de {@link MeetingRules#projected}). */
    static List<ProjectedMeeting> projections(SeriesRow row, String withName, MeetingRules.CalendarRange range,
                                              OffsetDateTime now) {
        if (row == null || !MeetingRules.ACTIVE.equals(row.status()) || row.terms() == null || !row.terms().recurring()) {
            return List.of();
        }
        List<ProjectedMeeting> items = new ArrayList<>();
        int duration = row.terms().durationMinutes();
        for (OffsetDateTime start : MeetingRules.projected(row.nextDate(), row.terms().time(), row.terms().frequency(), range, now)) {
            OffsetDateTime utc = start.withOffsetSameInstant(ZoneOffset.UTC);
            items.add(new ProjectedMeeting(row.id(), row.learnerId(), row.teacherId(), withName, utc.toString(),
                    utc.plusMinutes(duration).toString(), duration));
        }
        return items;
    }

    /** Élèves sans rencontre prévue dans les sept jours, dans l'ordre des noms (règles de {@link MeetingRules}). */
    static List<ToPlanItem> toPlan(Map<UUID, String> names, Map<UUID, SeriesRow> series, List<MeetingRow> meetings,
                                   OffsetDateTime now) {
        Map<UUID, List<MeetingRules.Slot>> slots = new LinkedHashMap<>();
        for (MeetingRow meeting : meetings) {
            slots.computeIfAbsent(meeting.learnerId(), id -> new ArrayList<>())
                    .add(new MeetingRules.Slot(meeting.startsAt(), meeting.durationMinutes(), meeting.status()));
        }
        List<ToPlanItem> items = new ArrayList<>();
        for (Map.Entry<UUID, String> learner : names.entrySet()) {
            List<MeetingRules.Slot> own = slots.getOrDefault(learner.getKey(), List.of());
            if (!MeetingRules.needsMeeting(own, now)) continue;
            SeriesRow row = series.get(learner.getKey());
            OffsetDateTime next = MeetingRules.nextPlanned(own, now);
            items.add(new ToPlanItem(learner.getKey(), learner.getValue(),
                    MeetingRules.planState(row == null ? null : row.status(), row == null ? null : row.proposedBy()),
                    next == null ? null : next.toString()));
        }
        return items;
    }

    /** Élèves dont l'appelant est le professeur référent (lus chez Identités), avec leur nom. */
    private Map<UUID, String> referred(UUID callerId) {
        Map<UUID, String> names = new LinkedHashMap<>();
        for (JsonNode learner : identities.learners(callerId)) {
            if (!callerId.toString().equals(learner.path("teacherId").asText())) continue;
            names.put(UUID.fromString(learner.path("id").asText()), learner.path("displayName").asText(""));
        }
        return names;
    }

    /**
     * Séries en vigueur du professeur, par élève : rencontres régulières complétées ; la série d'un élève parti (autre
     * référent, fin de l'accompagnement, compte effacé) s'arrête.
     */
    private Map<UUID, SeriesRow> liveSeries(UUID callerId, Map<UUID, String> names, OffsetDateTime now, String operation) {
        return store.transaction(operation, connection -> {
            Map<UUID, SeriesRow> live = new LinkedHashMap<>();
            for (SeriesRow row : MeetingStore.liveOfTeacher(connection, callerId)) {
                if (!names.containsKey(row.learnerId())) {
                    MeetingStore.lock(connection, row.learnerId());
                    stopStale(connection, row, now);
                    continue;
                }
                topUp(connection, row, now);
                live.put(row.learnerId(), MeetingStore.series(connection, row.id()));
            }
            return live;
        });
    }

    // --- Série ---------------------------------------------------------------------------------------------------------

    /** Proposition (ou contre-proposition, ou changement d'une série en vigueur) de l'élève ou de son référent. */
    @POST
    @Path("/meetings/series")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings propose(ProposalRequest request) {
        UUID callerId = actor.id();
        if (request == null) throw HttpError.badRequest("Indiquez la rencontre proposée.");
        Viewer viewer = access.viewer(callerId, access.resolve(callerId, request.learnerId()));
        Party party = party(viewer);
        if (!viewer.accompanied()) {
            throw HttpError.conflict("Les rencontres en visio se font avec un professeur référent : cet élève n’en a pas.");
        }
        OffsetDateTime now = OffsetDateTime.now();
        Terms terms = MeetingRules.checkTerms(request.firstDate(), request.firstTime(), request.frequency(), request.weekday(),
                request.time(), request.durationMinutes(), now);
        String link = party == Party.TEACHER ? MeetingRules.checkLink(request.link()) : null;
        String note = MeetingRules.checkNote(request.note());
        reconcile(viewer, now);
        store.transaction("propose meetings", connection -> {
            MeetingStore.lock(connection, viewer.learnerId());
            SeriesRow live = MeetingStore.live(connection, viewer.learnerId());
            UUID seriesId;
            boolean change = live != null && live.terms() != null;
            if (live == null) {
                seriesId = MeetingStore.insertSeries(connection, viewer.learnerId(), viewer.teacherId(),
                        new Proposal(terms, link), party.code, callerId, note);
            } else {
                seriesId = live.id();
                MeetingStore.propose(connection, seriesId, new Proposal(terms, link), party.code, callerId, note);
            }
            SeriesRow saved = MeetingStore.series(connection, seriesId);
            ObjectNode data = MeetingStore.terms(MeetingStore.data(saved, callerId), terms).put("proposedBy", party.code)
                    .put("change", change).put("counter", live != null && live.proposal() != null && !party.code.equals(live.proposedBy()));
            MeetingStore.emit(connection, "learning.meeting_proposed", seriesId, viewer.learnerId(), data);
            return null;
        });
        return view(viewer, now);
    }

    /** L'autre partie accepte la proposition ; le professeur peut y joindre le lien de visio. */
    @POST
    @Path("/meetings/series/{seriesId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings accept(@PathParam("seriesId") UUID seriesId, LinkRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        Party party = party(context.viewer());
        OffsetDateTime now = OffsetDateTime.now();
        String given = party == Party.TEACHER && request != null ? MeetingRules.checkLink(request.link()) : null;
        store.transaction("accept meetings", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            if (row.proposal() == null) throw HttpError.conflict("Aucune proposition n’attend de réponse.");
            if (!MeetingRules.canAccept(party, row.proposedBy())) {
                throw HttpError.forbidden("C’est l’autre personne qui répond à cette proposition.");
            }
            Terms terms = row.proposal().terms();
            if (terms.firstAt() != null && !terms.firstAt().isAfter(now)) {
                throw HttpError.conflict("La première rencontre proposée est passée : proposez un autre moment.");
            }
            String link = given != null ? given : row.proposal().link() != null ? row.proposal().link() : row.link();
            MeetingStore.deleteUpcoming(connection, row.id(), now);
            int sequence = row.nextSequence();
            if (terms.firstAt() != null) {
                MeetingStore.insertMeeting(connection, row, sequence, terms.firstAt(), terms.durationMinutes());
                sequence++;
            }
            MeetingStore.accept(connection, row.id(), terms, link, sequence, MeetingRules.firstRecurring(terms, now));
            SeriesRow accepted = MeetingStore.series(connection, row.id());
            topUp(connection, accepted, now);
            ObjectNode data = MeetingStore.terms(MeetingStore.data(accepted, callerId), terms)
                    .put("proposedBy", row.proposedBy()).put("change", row.terms() != null).put("hasLink", link != null);
            MeetingStore.emit(connection, "learning.meeting_series_accepted", row.id(), row.learnerId(), data);
            return null;
        });
        return view(context.viewer(), now);
    }

    /** L'auteur retire sa proposition : la série en vigueur reste telle quelle ; sans série en vigueur, elle s'arrête. */
    @POST
    @Path("/meetings/series/{seriesId}/withdraw")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings withdraw(@PathParam("seriesId") UUID seriesId, ReasonRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        Party party = party(context.viewer());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("withdraw meetings", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            if (row.proposal() == null) throw HttpError.conflict("Aucune proposition à retirer.");
            if (!party.code.equals(row.proposedBy())) throw HttpError.forbidden("Seul l’auteur retire sa proposition.");
            if (row.terms() == null) MeetingStore.stop(connection, row.id(), "withdrawn", null);
            else MeetingStore.clearProposal(connection, row.id());
            MeetingStore.emit(connection, "learning.meeting_series_withdrawn", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("change", row.terms() != null));
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Suspend la série (rencontres à venir effacées) ; motif facultatif. */
    @POST
    @Path("/meetings/series/{seriesId}/pause")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings pause(@PathParam("seriesId") UUID seriesId, ReasonRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        party(context.viewer());
        String reason = MeetingRules.checkNote(request == null ? null : request.reason());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("pause meetings", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            if (!MeetingRules.ACTIVE.equals(row.status())) throw HttpError.conflict("Seule une série en cours se suspend.");
            MeetingStore.deleteUpcoming(connection, row.id(), now);
            MeetingStore.pause(connection, row.id(), reason);
            MeetingStore.emit(connection, "learning.meeting_series_paused", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("hasReason", reason != null));
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Reprend une série suspendue au prochain jour prévu. */
    @POST
    @Path("/meetings/series/{seriesId}/resume")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings resume(@PathParam("seriesId") UUID seriesId, ReasonRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        party(context.viewer());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("resume meetings", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            if (!MeetingRules.PAUSED.equals(row.status()) || row.terms() == null) {
                throw HttpError.conflict("Seule une série suspendue se reprend.");
            }
            LocalDate next = row.terms().recurring()
                    ? MeetingRules.nextWeekday(row.terms().weekday(), row.terms().time(), now) : null;
            MeetingStore.resume(connection, row.id(), next);
            topUp(connection, MeetingStore.series(connection, row.id()), now);
            ObjectNode data = MeetingStore.data(row, callerId);
            if (next != null) data.put("nextAt", MeetingRules.at(next, row.terms().time()).toString());
            MeetingStore.emit(connection, "learning.meeting_series_resumed", row.id(), row.learnerId(), data);
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Arrête la série (ou décline une première proposition) ; rencontres à venir effacées, motif facultatif. */
    @POST
    @Path("/meetings/series/{seriesId}/stop")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings stop(@PathParam("seriesId") UUID seriesId, ReasonRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        Party party = party(context.viewer());
        String reason = MeetingRules.checkNote(request == null ? null : request.reason());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("stop meetings", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            MeetingStore.deleteUpcoming(connection, row.id(), now);
            MeetingStore.stop(connection, row.id(), party.code, reason);
            MeetingStore.emit(connection, "learning.meeting_series_stopped", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("cause", party.code).put("hasReason", reason != null)
                            .put("wasProposed", row.terms() == null));
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Lien de visio de la série, donné ou retiré par le professeur référent. */
    @PUT
    @Path("/meetings/series/{seriesId}/link")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings seriesLink(@PathParam("seriesId") UUID seriesId, LinkRequest request) {
        UUID callerId = actor.id();
        Context context = series(callerId, seriesId);
        if (party(context.viewer()) != Party.TEACHER) throw HttpError.forbidden("Le professeur donne le lien de la visio.");
        String link = MeetingRules.checkLink(request == null ? null : request.link());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("meeting series link", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            SeriesRow row = liveSeries(connection, seriesId);
            MeetingStore.seriesLink(connection, row.id(), link);
            MeetingStore.emit(connection, "learning.meeting_link_changed", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("hasLink", link != null).put("scope", "series"));
            return null;
        });
        return view(context.viewer(), now);
    }

    // --- Une rencontre ---------------------------------------------------------------------------------------------------

    /** Déplace une rencontre prévue (jour et heure de Paris, durée facultative) ; motif facultatif. */
    @POST
    @Path("/meetings/{meetingId}/move")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings move(@PathParam("meetingId") UUID meetingId, MoveRequest request) {
        UUID callerId = actor.id();
        if (request == null) throw HttpError.badRequest("Indiquez le nouveau jour et la nouvelle heure.");
        Context context = meeting(callerId, meetingId);
        party(context.viewer());
        OffsetDateTime now = OffsetDateTime.now();
        OffsetDateTime start = MeetingRules.checkStart(request.date(), request.time(), now);
        String reason = MeetingRules.checkNote(request.reason());
        store.transaction("move meeting", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            MeetingRow row = liveMeeting(connection, meetingId);
            if (!MeetingRules.changeable(row.status(), row.startsAt(), now)) {
                throw HttpError.conflict("Cette rencontre ne se déplace plus : elle a commencé ou n’est plus prévue.");
            }
            int duration = request.durationMinutes() == null ? row.durationMinutes() : MeetingRules.checkDuration(request.durationMinutes());
            MeetingStore.move(connection, row.id(), start, duration, reason, callerId);
            ObjectNode data = MeetingStore.data(row, callerId).put("startsAt", start.toString()).put("durationMinutes", duration)
                    .put("previousStartsAt", row.startsAt().toString()).put("hasReason", reason != null);
            MeetingStore.emit(connection, "learning.meeting_moved", row.id(), row.learnerId(), data);
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Annule une rencontre prévue ; motif facultatif. */
    @POST
    @Path("/meetings/{meetingId}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings cancel(@PathParam("meetingId") UUID meetingId, ReasonRequest request) {
        UUID callerId = actor.id();
        Context context = meeting(callerId, meetingId);
        party(context.viewer());
        String reason = MeetingRules.checkNote(request == null ? null : request.reason());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("cancel meeting", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            MeetingRow row = liveMeeting(connection, meetingId);
            if (!MeetingRules.changeable(row.status(), row.startsAt(), now)) {
                throw HttpError.conflict("Cette rencontre ne s’annule plus : elle a commencé ou n’est plus prévue.");
            }
            MeetingStore.cancel(connection, row.id(), reason, callerId);
            MeetingStore.emit(connection, "learning.meeting_cancelled", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("hasReason", reason != null));
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Lien propre à une rencontre (null : celui de la série), par le professeur référent. */
    @PUT
    @Path("/meetings/{meetingId}/link")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings meetingLink(@PathParam("meetingId") UUID meetingId, LinkRequest request) {
        UUID callerId = actor.id();
        Context context = meeting(callerId, meetingId);
        if (party(context.viewer()) != Party.TEACHER) throw HttpError.forbidden("Le professeur donne le lien de la visio.");
        String link = MeetingRules.checkLink(request == null ? null : request.link());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("meeting link", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            MeetingRow row = liveMeeting(connection, meetingId);
            if (!MeetingRules.PLANNED.equals(row.status()) || !row.endsAt().isAfter(now)) {
                throw HttpError.conflict("Le lien se change sur une rencontre prévue, pas encore terminée.");
            }
            MeetingStore.meetingLink(connection, row.id(), link);
            MeetingStore.emit(connection, "learning.meeting_link_changed", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("hasLink", link != null).put("scope", "meeting"));
            return null;
        });
        return view(context.viewer(), now);
    }

    /** Présence (« a eu lieu », « annulée », « élève absent ») et court compte rendu, par le professeur référent. */
    @POST
    @Path("/meetings/{meetingId}/report")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerMeetings report(@PathParam("meetingId") UUID meetingId, ReportRequest request) {
        UUID callerId = actor.id();
        if (request == null) throw HttpError.badRequest("Indiquez la présence.");
        Context context = meeting(callerId, meetingId);
        if (party(context.viewer()) != Party.TEACHER) throw HttpError.forbidden("Le professeur note la présence et le compte rendu.");
        String attendance = MeetingRules.checkAttendance(request.attendance());
        String report = MeetingRules.checkReport(request.report());
        OffsetDateTime now = OffsetDateTime.now();
        store.transaction("report meeting", connection -> {
            MeetingStore.lock(connection, context.viewer().learnerId());
            MeetingRow row = MeetingStore.meeting(connection, meetingId);
            if (row == null) throw HttpError.notFound("Rencontre introuvable.");
            if (!row.teacherId().equals(callerId)) throw HttpError.forbidden("Le professeur de cette rencontre note sa présence.");
            if (!MeetingRules.reportable(row.startsAt(), now)) {
                throw HttpError.conflict("La présence se note une fois la rencontre commencée.");
            }
            MeetingStore.report(connection, row.id(), attendance, report, callerId);
            MeetingStore.emit(connection, "learning.meeting_reported", row.id(), row.learnerId(),
                    MeetingStore.data(row, callerId).put("attendance", attendance).put("hasReport", report != null)
                            .put("first", row.reportedAt() == null));
            return null;
        });
        return view(context.viewer(), now);
    }

    // --- Outils ------------------------------------------------------------------------------------------------------------

    /** Appelant vis-à-vis de l'élève d'une série ou d'une rencontre. */
    record Context(Viewer viewer) {}

    private Context series(UUID callerId, UUID seriesId) {
        SeriesRow row = store.read("read meeting series", connection -> MeetingStore.series(connection, seriesId));
        if (row == null) throw HttpError.notFound("Série de rencontres introuvable.");
        Viewer viewer = access.viewer(callerId, row.learnerId());
        reconcile(viewer, OffsetDateTime.now());
        return new Context(viewer);
    }

    private Context meeting(UUID callerId, UUID meetingId) {
        MeetingRow row = store.read("read meeting", connection -> MeetingStore.meeting(connection, meetingId));
        if (row == null) throw HttpError.notFound("Rencontre introuvable.");
        Viewer viewer = access.viewer(callerId, row.learnerId());
        reconcile(viewer, OffsetDateTime.now());
        return new Context(viewer);
    }

    /** Partie de l'appelant : l'élève ou son référent ; 403 pour l'équipe qui lit seulement. */
    static Party party(Viewer viewer) {
        if (viewer.learner()) return Party.LEARNER;
        if (viewer.referent()) return Party.TEACHER;
        throw HttpError.forbidden("Seuls l’élève et son professeur référent organisent leurs rencontres.");
    }

    /** Partie de l'appelant, ou null pour une lecture seule. */
    static Party partyOrNull(Viewer viewer) {
        return viewer.learner() && viewer.accompanied() ? Party.LEARNER : viewer.referent() ? Party.TEACHER : null;
    }

    private static SeriesRow liveSeries(Connection connection, UUID seriesId) throws SQLException {
        SeriesRow row = MeetingStore.series(connection, seriesId);
        if (row == null) throw HttpError.notFound("Série de rencontres introuvable.");
        if (!row.live()) throw HttpError.conflict("Cette série de rencontres est arrêtée.");
        return row;
    }

    private static MeetingRow liveMeeting(Connection connection, UUID meetingId) throws SQLException {
        MeetingRow row = MeetingStore.meeting(connection, meetingId);
        if (row == null) throw HttpError.notFound("Rencontre introuvable.");
        SeriesRow series = MeetingStore.series(connection, row.seriesId());
        if (series == null || !series.live()) throw HttpError.conflict("Cette série de rencontres est arrêtée.");
        return row;
    }

    /**
     * Série de l'élève avec un autre professeur que son référent actuel (changement de professeur, fin de
     * l'accompagnement) : arrêtée ; sinon, rencontres régulières complétées jusqu'à l'horizon.
     */
    private void reconcile(Viewer viewer, OffsetDateTime now) {
        SeriesRow live = store.read("read meetings", connection -> MeetingStore.live(connection, viewer.learnerId()));
        if (live == null) return;
        boolean stale = !live.teacherId().equals(viewer.teacherId());
        boolean due = MeetingRules.ACTIVE.equals(live.status()) && live.nextDate() != null
                && !live.nextDate().isAfter(LocalDate.now(MeetingRules.ZONE).plusDays(MeetingRules.HORIZON_DAYS));
        if (!stale && !due) return;
        store.transaction("reconcile meetings", connection -> {
            MeetingStore.lock(connection, viewer.learnerId());
            SeriesRow row = MeetingStore.live(connection, viewer.learnerId());
            if (row == null) return null;
            if (!row.teacherId().equals(viewer.teacherId())) stopStale(connection, row, now);
            else topUp(connection, row, now);
            return null;
        });
    }

    private static void stopStale(Connection connection, SeriesRow row, OffsetDateTime now) throws SQLException {
        MeetingStore.deleteUpcoming(connection, row.id(), now);
        MeetingStore.stop(connection, row.id(), "teacher_changed", null);
        MeetingStore.emit(connection, "learning.meeting_series_stopped", row.id(), row.learnerId(),
                MeetingStore.data(row, null).put("cause", "teacher_changed").put("hasReason", false)
                        .put("wasProposed", row.terms() == null));
    }

    /** Crée les rencontres régulières jusqu'à l'horizon (huit semaines) ; renvoie le nombre de rencontres créées. */
    static int topUp(Connection connection, SeriesRow row, OffsetDateTime now) throws SQLException {
        if (row == null || !MeetingRules.ACTIVE.equals(row.status()) || row.terms() == null || !row.terms().recurring()
                || row.nextDate() == null) {
            return 0;
        }
        List<LocalDate> dates = MeetingRules.dueDates(row.nextDate(), row.terms().time(), row.terms().frequency(), now);
        if (dates.isEmpty()) return 0;
        int sequence = row.nextSequence();
        int created = 0;
        for (LocalDate day : dates) {
            OffsetDateTime start = MeetingRules.at(day, row.terms().time());
            // Une date déjà passée (traitement en retard) n'est pas créée : la série reprend à la suivante.
            if (start.isAfter(now) && MeetingStore.insertMeeting(connection, row, sequence, start, row.terms().durationMinutes())) {
                created++;
            }
            sequence++;
        }
        MeetingStore.advance(connection, row.id(), sequence, dates.getLast().plusDays(MeetingRules.step(row.terms().frequency())));
        return created;
    }

    private LearnerMeetings view(Viewer viewer, OffsetDateTime now) {
        Party party = partyOrNull(viewer);
        record Read(SeriesRow series, List<MeetingRow> meetings) {}
        Read read = store.read("read meetings", connection -> new Read(MeetingStore.latest(connection, viewer.learnerId()),
                MeetingStore.ofLearner(connection, viewer.learnerId(), now.minusYears(2))));
        SeriesRow series = read.series();
        Map<UUID, SeriesRow> live = series != null && series.live() ? Map.of(series.id(), series) : Map.of();
        List<MeetingView> upcoming = new ArrayList<>();
        List<MeetingView> past = new ArrayList<>();
        List<MeetingRules.Past> history = new ArrayList<>();
        for (MeetingRow meeting : read.meetings()) {
            history.add(new MeetingRules.Past(meeting.startsAt(), meeting.status()));
            if (meeting.endsAt().isAfter(now)) {
                SeriesRow of = live.get(meeting.seriesId());
                if (of != null) upcoming.add(meetingView(meeting, of, party, now));
            } else {
                past.add(meetingView(meeting, live.get(meeting.seriesId()), party, now));
            }
        }
        past.sort(Comparator.comparing(MeetingView::startsAt).reversed());
        MeetingRules.Stats stats = MeetingRules.stats(history, now);
        boolean canPropose = party != null && viewer.accompanied();
        String teacherName = viewer.teacherId() == null ? null : staffNames.resolver(viewer).name(viewer.teacherId());
        return new LearnerMeetings(viewer.learnerId(), viewer.teacherId(), teacherName, viewer.accompanied(), canPropose,
                party == null ? null : party.code,
                series == null ? null : seriesView(series, party, canPropose, now), upcoming,
                past.subList(0, Math.min(PAST, past.size())),
                new StatsView(stats.held(), stats.absent(), stats.cancelled(),
                        stats.lastHeldAt() == null ? null : stats.lastHeldAt().toString(), stats.weeks(), stats.weeksWithMeeting()),
                now.toString());
    }

    static SeriesView seriesView(SeriesRow row, Party viewer, boolean canPropose, OffsetDateTime now) {
        boolean live = row.live();
        ProposalView proposal = row.proposal() == null ? null : new ProposalView(termsView(row.proposal().terms(),
                row.proposal().link()), row.proposedBy(), text(row.proposedAt()), row.proposalNote(),
                live && MeetingRules.canAccept(viewer, row.proposedBy()), viewer != null && viewer.code.equals(row.proposedBy()));
        return new SeriesView(row.id(), row.learnerId(), row.teacherId(), row.status(),
                row.terms() == null ? null : termsView(row.terms(), row.link()), row.link(), MeetingRules.service(row.link()),
                proposal, text(row.pausedAt()), row.pauseReason(), text(row.stoppedAt()), row.stopCause(), row.stopReason(),
                text(row.createdAt()), live && canPropose, live && viewer != null, live && viewer == Party.TEACHER);
    }

    static MeetingTermsView termsView(Terms terms, String link) {
        return new MeetingTermsView(text(terms.firstAt()), terms.frequency(), terms.weekday(),
                terms.time() == null ? null : terms.time().toString(), terms.durationMinutes(), link, MeetingRules.service(link));
    }

    /** series : série en vigueur de la rencontre, ou null (série arrêtée : lecture seule). */
    static MeetingView meetingView(MeetingRow row, SeriesRow series, Party viewer, OffsetDateTime now) {
        String link = row.link() != null ? row.link() : series == null ? null : series.link();
        boolean live = series != null;
        boolean changeable = live && viewer != null && MeetingRules.changeable(row.status(), row.startsAt(), now);
        boolean teacher = viewer == Party.TEACHER;
        return new MeetingView(row.id(), row.seriesId(), row.sequence(), row.startsAt().toString(), row.endsAt().toString(),
                row.durationMinutes(), row.status(), MeetingRules.PLANNED.equals(row.status()) ? link : null,
                MeetingRules.service(link), row.link() != null, text(row.movedFrom()), row.moveReason(), row.cancelReason(),
                row.report(), text(row.reportedAt()), changeable, changeable,
                teacher && MeetingRules.reportable(row.startsAt(), now),
                teacher && live && MeetingRules.PLANNED.equals(row.status()) && row.endsAt().isAfter(now));
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }

    // --- Formes ------------------------------------------------------------------------------------------------------------

    /**
     * Proposition : learnerId (professeur ; l'élève le laisse vide), première rencontre (firstDate AAAA-MM-JJ et
     * firstTime HH:MM, heure de Paris ; facultative sauf pour une seule rencontre), frequency (once, weekly, biweekly,
     * monthly), weekday (1 = lundi … 7) et time des rencontres régulières, durationMinutes (30, 45, 60), link (professeur
     * seulement), note (500 caractères).
     */
    public record ProposalRequest(String learnerId, String firstDate, String firstTime, String frequency, Integer weekday,
                                  String time, Integer durationMinutes, String link, String note) {}

    public record LinkRequest(String link) {}

    public record ReasonRequest(String reason) {}

    public record MoveRequest(String date, String time, Integer durationMinutes, String reason) {}

    public record ReportRequest(String attendance, String report) {}

    /** Termes d'une série ou d'une proposition ; service : meet, zoom, teams, whereby, jitsi, webex (d'après le lien). */
    public record MeetingTermsView(String firstAt, String frequency, Integer weekday, String time, int durationMinutes,
                                   String link, String service) {}

    /** Proposition en attente : canAccept pour l'autre partie, mine pour son auteur. */
    public record ProposalView(MeetingTermsView terms, String proposedBy, String proposedAt, String note, boolean canAccept,
                               boolean mine) {}

    /**
     * Série : status proposed | active | paused | stopped ; terms en vigueur (null tant que la première proposition
     * attend) ; stopCause learner | teacher | withdrawn | teacher_changed | account_erased.
     */
    public record SeriesView(UUID id, UUID learnerId, UUID teacherId, String status, MeetingTermsView terms, String link,
                             String service, ProposalView proposal, String pausedAt, String pauseReason, String stoppedAt,
                             String stopCause, String stopReason, String createdAt, boolean canPropose, boolean canManage,
                             boolean canEditLink) {}

    /**
     * Rencontre : status planned | cancelled | held | absent ; link (lien de la rencontre, sinon de la série ; servi tant
     * qu'elle est prévue) ; ownLink : lien propre à la rencontre ; movedFrom : heure prévue avant un déplacement.
     */
    public record MeetingView(UUID id, UUID seriesId, int sequence, String startsAt, String endsAt, int durationMinutes,
                              String status, String link, String service, boolean ownLink, String movedFrom,
                              String moveReason, String cancelReason, String report, String reportedAt, boolean canMove,
                              boolean canCancel, boolean canReport, boolean canEditLink) {}

    /** Régularité : rencontres tenues, élève absent, annulées ; semaines observées (huit au plus) et semaines tenues. */
    public record StatsView(int held, int absent, int cancelled, String lastHeldAt, int weeks, int weeksWithMeeting) {}

    /** Rencontres d'un élève ; viewerParty : learner | teacher (null : lecture seule). */
    public record LearnerMeetings(UUID learnerId, UUID teacherId, String teacherName, boolean accompanied, boolean canPropose,
                                  String viewerParty, SeriesView series, List<MeetingView> upcoming, List<MeetingView> past,
                                  StatsView stats, String now) {}

    public record AgendaItem(UUID learnerId, String learnerName, SeriesView series, List<MeetingView> upcoming,
                             List<MeetingView> toReport) {}

    public record MeetingAgenda(List<AgendaItem> learners, String now) {}

    /**
     * EVO-143 : élève sans rencontre prévue dans les sept jours ; state none | learner_proposal | teacher_proposal |
     * paused | active ; nextAt : prochaine rencontre prévue au-delà des sept jours, ou null.
     */
    public record ToPlanItem(UUID learnerId, String learnerName, String state, String nextAt) {}

    /**
     * EVO-143 : élèves concernés (dans l'ordre des noms), nombre d'élèves accompagnés, fenêtre (days, until : fin de la
     * fenêtre) et heure du serveur.
     */
    public record MeetingsToPlan(List<ToPlanItem> learners, int accompanied, int days, String until, String now) {}

    /**
     * EVO-153 : rencontre du calendrier ; withName : nom de l'autre partie (le professeur référent actuel pour l'élève,
     * null pour un ancien professeur ; l'élève pour le professeur).
     */
    public record CalendarMeeting(UUID learnerId, UUID teacherId, String withName, MeetingView meeting) {}

    /** EVO-153 : rencontre régulière à venir d'une série en cours, pas encore créée (sans lien ni action). */
    public record ProjectedMeeting(UUID seriesId, UUID learnerId, UUID teacherId, String withName, String startsAt,
                                   String endsAt, int durationMinutes) {}

    /** EVO-153 : période lue (jours de Paris inclus), fuseau des jours, rencontres et rencontres régulières annoncées. */
    public record MeetingCalendar(String from, String to, String zone, List<CalendarMeeting> meetings,
                                  List<ProjectedMeeting> projected, String now) {}
}
