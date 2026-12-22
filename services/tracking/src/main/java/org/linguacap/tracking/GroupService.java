package org.linguacap.tracking;

import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.ExchangeStore.Person;
import org.linguacap.tracking.GroupRules.Party;
import org.linguacap.tracking.GroupStore.GroupRow;
import org.linguacap.tracking.GroupStore.Member;
import org.linguacap.tracking.GroupStore.MessageRow;
import org.linguacap.tracking.GroupStore.Summary;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;

/**
 * Groupes de discussion (EVO-129) : décisions et formes servies, pour GroupResource (interface), GroupInternalResource
 * (groupes tenus par un autre service) et MessageActionResource (réactions, suppression, « en train d'écrire »).
 *
 * <p>Contacts d'une personne (à qui elle peut déjà écrire, GroupRules.canTalk) : pour un professeur, ses élèves
 * référents, les élèves qu'il corrige et les membres actifs de son école ; pour un élève, son professeur référent ou son
 * correcteur, les professeurs de son école et, si l'école ouvre les messages entre élèves, ses camarades. Identités est
 * lue en direct pour l'équipe des élèves ; les écoles le sont d'après leur projection dans Suivi.
 */
@RequestScoped
class GroupService {
    static final int PAGE = 30;

    @Inject ExchangeDirectory directory;
    @Inject ExchangeStore exchanges;
    @Inject SchoolStore schools;
    @Inject GroupStore store;
    @Inject MessageExtras extras;
    @Inject MessageFiles files;
    @Inject Pushes pushes;

    // --- Contacts -------------------------------------------------------------------------------------------------

    /** Personne que l'appelant peut ajouter à un groupe ; relation : teacher, reviewer, learner, reviewed, school. */
    record Contact(UUID id, String name, String photoUrl, String role, String relation, UUID schoolId) {}

    /** Contacts de l'appelant, par nom ; vide pour l'administration et un suiveur. */
    Map<UUID, Contact> contacts(Caller caller) {
        Map<UUID, Contact> contacts = new LinkedHashMap<>();
        if (caller.admin() || caller.follower() || !(caller.learner() || caller.staff())) return contacts;
        boolean learnerViewer = caller.learner();
        if (caller.learner()) {
            Learner self = directory.learner(caller.id());
            Map<UUID, Person> known = exchanges.people(java.util.stream.Stream.of(self.teacherId(), self.reviewerId())
                    .filter(java.util.Objects::nonNull).toList());
            if (self.teacherId() != null) {
                Person teacher = known.get(self.teacherId());
                contacts.put(self.teacherId(), new Contact(self.teacherId(), teacher == null ? "Votre professeur" : teacher.name(),
                        teacher == null ? null : teacher.photoUrl(), ExchangeRules.TEACHER, "teacher", null));
            } else if (self.reviewerId() != null) {
                Person reviewer = known.get(self.reviewerId());
                contacts.put(self.reviewerId(), new Contact(self.reviewerId(), reviewer == null ? "Votre correcteur" : reviewer.name(),
                        reviewer == null ? null : reviewer.photoUrl(), "staff", "reviewer", null));
            }
        } else {
            if (caller.teacher()) {
                for (Learner learner : directory.roster().values()) {
                    contacts.put(learner.id(), new Contact(learner.id(), learner.name(), learner.photoUrl(), ExchangeRules.LEARNER,
                            "learner", null));
                }
            }
            if (caller.correction()) {
                for (Learner learner : directory.reviewed().values()) {
                    contacts.putIfAbsent(learner.id(), new Contact(learner.id(), learner.name(), learner.photoUrl(),
                            ExchangeRules.LEARNER, "reviewed", null));
                }
            }
        }
        MemberRow mine = schools.membership(caller.id());
        SchoolRow school = mine == null || !mine.active() ? null : schools.school(mine.schoolId());
        if (school != null && school.active()) {
            List<MemberRow> members = schools.activeMembers(school.id());
            List<UUID> ids = members.stream().map(MemberRow::profileId).filter(id -> !id.equals(caller.id())).toList();
            Map<UUID, Person> people = exchanges.people(ids);
            List<UUID> unnamed = new ArrayList<>();
            for (MemberRow member : members) {
                if (member.profileId().equals(caller.id()) || contacts.containsKey(member.profileId())) continue;
                if (mine.learner() && member.learner() && !school.peerMessages()) continue;
                Person person = people.get(member.profileId());
                if (person == null && member.learner()) unnamed.add(member.profileId());
                String name = person == null ? (member.teacher() ? "Professeur de l’école" : "") : person.name();
                contacts.put(member.profileId(), new Contact(member.profileId(), name, person == null ? null : person.photoUrl(),
                        member.learner() ? ExchangeRules.LEARNER : ExchangeRules.TEACHER, "school", school.id()));
            }
            if (!unnamed.isEmpty()) {
                for (Map.Entry<UUID, String> entry : directory.learnerNames(unnamed).entrySet()) {
                    Contact contact = contacts.get(entry.getKey());
                    if (contact != null) contacts.put(entry.getKey(), new Contact(contact.id(), entry.getValue(), contact.photoUrl(),
                            contact.role(), contact.relation(), contact.schoolId()));
                }
            }
        }
        Map<UUID, Contact> shown = new LinkedHashMap<>();
        contacts.values().stream().filter(contact -> !contact.name().isBlank())
                .map(contact -> learnerViewer && ExchangeRules.LEARNER.equals(contact.role())
                        ? new Contact(contact.id(), SchoolRules.shortName(contact.name()), contact.photoUrl(), contact.role(),
                        contact.relation(), contact.schoolId()) : contact)
                .sorted(Comparator.comparing(Contact::name, String.CASE_INSENSITIVE_ORDER))
                .forEach(contact -> shown.put(contact.id(), contact));
        return shown;
    }

    // --- Groupes de l'appelant ------------------------------------------------------------------------------------

    List<GroupView> list(Caller caller) {
        if (caller.admin() || caller.follower()) return List.of();
        List<Summary> rows = store.groupsOf(caller.id());
        Map<UUID, Person> people = authors(rows.stream().map(Summary::last).filter(java.util.Objects::nonNull).toList());
        List<GroupView> groups = new ArrayList<>();
        for (Summary row : rows) groups.add(summaryView(caller, row, people));
        groups.sort(Comparator.comparing((GroupView group) -> group.unread() == 0)
                .thenComparing(group -> group.lastMessage() == null ? group.createdAt() : group.lastMessage().sentAt(),
                        Comparator.reverseOrder()));
        return groups;
    }

    /** Groupe vu par un de ses membres : ses membres, ses droits (gérer, écrire) et la raison d'une lecture seule. */
    GroupDetail detail(Caller caller, UUID groupId) {
        Context context = context(caller, groupId);
        return detail(caller, context);
    }

    private GroupDetail detail(Caller caller, Context context) {
        Summary summary = store.summary(caller.id(), context.group().id());
        Map<UUID, Person> people = exchanges.people(context.members().stream().map(Member::memberId).toList());
        List<MemberView> members = new ArrayList<>();
        for (Member member : context.members()) {
            Person person = people.get(member.memberId());
            members.add(new MemberView(member.memberId(), name(caller, person), person == null ? null : person.photoUrl(),
                    member.role(), person == null ? null : person.role(), member.memberId().equals(caller.id()),
                    MessageResource.instant(member.joinedAt())));
        }
        String refusal = writeRefusal(caller, context);
        boolean manage = GroupRules.manages(context.me().role()) && !context.group().managed() && !context.group().closed();
        GroupView view = summaryView(caller, summary, authors(summary.last() == null ? List.of() : List.of(summary.last())));
        return new GroupDetail(view, members, manage, GroupRules.OWNER.equals(context.me().role()) && manage,
                refusal == null, refusal);
    }

    /**
     * Création par l'appelant (propriétaire) : groupe libre avec des personnes à qui il peut déjà écrire, ou groupe de son
     * école (principal, professeurs) avec des membres de l'école. Rejouée (clientId), renvoie le même groupe.
     */
    GroupDetail create(Caller caller, String kindValue, String nameValue, String refValue, List<String> memberValues,
                       String clientValue) {
        GroupRules.checkCreator(caller);
        String kind = GroupRules.kind(kindValue);
        String name = GroupRules.name(nameValue);
        UUID clientId = ExchangeRules.clientId(clientValue);
        Set<UUID> wanted = ids(memberValues);
        wanted.remove(caller.id());
        if (wanted.isEmpty()) throw HttpError.badRequest(GroupRules.NOBODY);
        if (wanted.size() > GroupRules.MAX_ADDED) throw HttpError.conflict(GroupRules.TOO_MANY);
        UUID refId = null;
        if (GroupRules.SCHOOL.equals(kind)) {
            SchoolRow school = teachingSchool(caller, refValue);
            refId = school.id();
            Set<UUID> members = new LinkedHashSet<>();
            for (MemberRow member : schools.activeMembers(school.id())) members.add(member.profileId());
            if (!members.containsAll(wanted)) throw HttpError.forbidden(GroupRules.SCHOOL_ONLY);
        } else {
            if (refValue != null && !refValue.isBlank()) throw HttpError.badRequest("Un groupe libre n’a pas de référence.");
            if (!contacts(caller).keySet().containsAll(wanted)) throw HttpError.forbidden(GroupRules.NOT_CONTACT);
        }
        GroupRow group = store.create(caller.id(), kind, name, refId, wanted, clientId);
        // EVO-145 : avis d'ajout aux membres, aussitôt sur les appareils hors connexion.
        dispatch();
        return detail(caller, context(caller, group.id()));
    }

    /** Nom (propriétaire, administrateurs ; jamais un groupe tenu). */
    GroupDetail rename(Caller caller, UUID groupId, String nameValue) {
        Context context = managed(caller, groupId);
        store.update(groupId, caller.id(), GroupRules.name(nameValue), null, false);
        return detail(caller, context(caller, groupId));
    }

    /** Image du groupe (adresse publique d'une image déposée, null : aucune), posée après le contrôle de Médias. */
    GroupDetail photo(Caller caller, UUID groupId, String url) {
        managed(caller, groupId);
        store.update(groupId, caller.id(), null, url, true);
        return detail(caller, context(caller, groupId));
    }

    /** Contrôle des droits sur l'image avant l'appel à Médias. */
    void checkPhoto(Caller caller, UUID groupId) {
        managed(caller, groupId);
    }

    /** Ajout de membres (propriétaire, administrateurs) : contacts de l'appelant, ou membres de l'école du groupe. */
    GroupDetail addMembers(Caller caller, UUID groupId, List<String> memberValues) {
        Context context = managed(caller, groupId);
        Set<UUID> wanted = ids(memberValues);
        for (Member member : context.members()) wanted.remove(member.memberId());
        if (wanted.isEmpty()) throw HttpError.badRequest(GroupRules.NOBODY);
        if (GroupRules.SCHOOL.equals(context.group().kind())) {
            Set<UUID> members = new LinkedHashSet<>();
            for (MemberRow member : schools.activeMembers(context.group().refId())) members.add(member.profileId());
            if (!members.containsAll(wanted)) throw HttpError.forbidden(GroupRules.SCHOOL_ONLY);
        } else if (!contacts(caller).keySet().containsAll(wanted)) {
            throw HttpError.forbidden(GroupRules.NOT_CONTACT);
        }
        store.addMembers(groupId, caller.id(), wanted);
        dispatch();
        return detail(caller, context(caller, groupId));
    }

    /** Retrait d'un membre : le propriétaire retire tout membre, un administrateur des membres seulement. */
    GroupDetail removeMember(Caller caller, UUID groupId, UUID memberId) {
        Context context = managed(caller, groupId);
        if (memberId.equals(caller.id())) throw HttpError.badRequest("Pour partir, quittez le groupe.");
        Member target = context.members().stream().filter(member -> member.memberId().equals(memberId)).findFirst()
                .orElseThrow(() -> HttpError.notFound("Ce membre ne fait pas partie du groupe."));
        if (GroupRules.OWNER.equals(target.role())) throw HttpError.conflict(GroupRules.OWNER_STAYS);
        if (GroupRules.ADMIN.equals(context.me().role()) && !GroupRules.MEMBER.equals(target.role())) {
            throw HttpError.forbidden(GroupRules.ADMINS_ONLY_MEMBERS);
        }
        store.removeMember(groupId, caller.id(), memberId);
        dispatch();
        return detail(caller, context(caller, groupId));
    }

    /** Avis d'ajout ou de retrait (MessageNotices) poussés aussitôt, comme un message (au plus 3 s d'attente). */
    private void dispatch() {
        if (pushes != null) pushes.dispatch(ExchangeStore.PUSH_WAIT);
    }

    /** Rôle d'un membre (propriétaire seul) : admin, member, ou owner (transmission : il devient administrateur). */
    GroupDetail setRole(Caller caller, UUID groupId, UUID memberId, String roleValue) {
        Context context = managed(caller, groupId);
        String role = GroupRules.role(roleValue);
        if (!GroupRules.OWNER.equals(context.me().role())) throw HttpError.forbidden(GroupRules.OWNER_ONLY);
        if (memberId.equals(caller.id())) throw HttpError.badRequest("Transmettez votre rôle à un autre membre.");
        if (context.members().stream().noneMatch(member -> member.memberId().equals(memberId))) {
            throw HttpError.notFound("Ce membre ne fait pas partie du groupe.");
        }
        store.setRole(groupId, caller.id(), memberId, role);
        return detail(caller, context(caller, groupId));
    }

    /** Départ de l'appelant (« … a quitté le groupe ») ; jamais d'un groupe tenu par sa classe ou son école. */
    void leave(Caller caller, UUID groupId) {
        Context context = context(caller, groupId);
        if (context.group().managed()) throw HttpError.conflict(GroupRules.MANAGED_LEAVE);
        store.removeMember(groupId, caller.id(), caller.id());
    }

    // --- Messages -------------------------------------------------------------------------------------------------

    /** Page d'un groupe, du plus ancien au plus récent ; nextBefore : borne de la page plus ancienne (null au début). */
    GroupPage page(Caller caller, UUID groupId, OffsetDateTime before, int limit) {
        Context context = context(caller, groupId);
        List<MessageRow> rows = store.page(groupId, before, limit + 1);
        boolean more = rows.size() > limit;
        List<MessageRow> page = more ? rows.subList(1, rows.size()) : rows;
        Set<UUID> cited = new LinkedHashSet<>();
        for (MessageRow row : page) if (row.replyToId() != null) cited.add(row.replyToId());
        Map<UUID, MessageRow> quoted = store.messages(groupId, cited);
        List<MessageRow> all = new ArrayList<>(page);
        all.addAll(quoted.values());
        Map<UUID, Person> people = authors(all);
        Map<UUID, List<MessageExtras.Reaction>> reactions = extras.reactions(page.stream()
                .filter(row -> !row.isEvent() && !row.deleted()).map(MessageRow::id).toList(), caller.id(), caller.learner());
        Map<UUID, List<MessageFiles.Attachment>> attachments = extras.attachments(page.stream()
                .filter(row -> row.attachmentCount() > 0 && !row.deleted() && !row.hidden()).map(MessageRow::id).toList());
        List<GroupMessage> messages = new ArrayList<>();
        for (MessageRow row : page) {
            messages.add(message(caller, row, people, context.members(), quoted.get(row.replyToId()),
                    reactions.getOrDefault(row.id(), List.of()), attachments.getOrDefault(row.id(), List.of())));
        }
        GroupView view = summaryView(caller, store.summary(caller.id(), groupId), people);
        return new GroupPage(view, messages, more && !page.isEmpty() ? MessageResource.instant(page.get(0).sentAt()) : null);
    }

    /** Envoi dans un groupe : membre qui peut écrire (403 sinon, avec la raison) ; 201, ou 200 au rejeu (clientId). */
    Sent send(Caller caller, UUID groupId, String textValue, String clientValue, String replyValue, List<String> fileValues) {
        Context context = context(caller, groupId);
        String refusal = writeRefusal(caller, context);
        if (refusal != null) throw HttpError.forbidden(refusal);
        List<UUID> fileIds = ExchangeRules.attachments(fileValues);
        String text = ExchangeRules.text(textValue, ExchangeRules.MESSAGE_MAX, "Le message", !fileIds.isEmpty());
        UUID clientId = ExchangeRules.clientId(clientValue);
        List<MessageFiles.Attachment> joined = files.attach(caller.id(), fileIds, clientId);
        GroupStore.Sent sent = store.send(groupId, caller.id(), text, clientId, MessageResource.replyTo(replyValue), joined);
        // EVO-138 : notification push aussitôt aux membres hors connexion (file remplie par la base), au plus 3 s.
        if (!sent.replay() && pushes != null) pushes.dispatch(ExchangeStore.PUSH_WAIT);
        MessageRow quoted = sent.message().replyToId() == null ? null : store.message(sent.message().replyToId());
        List<MessageRow> rows = new ArrayList<>(List.of(sent.message()));
        if (quoted != null) rows.add(quoted);
        GroupMessage message = message(caller, sent.message(), authors(rows), context.members(), quoted, List.of(),
                extras.attachments(List.of(sent.message().id())).getOrDefault(sent.message().id(), List.of()));
        return new Sent(message, sent.replay());
    }

    /** Lu jusqu'à un message ; renvoie les non-lus restants du groupe. */
    int read(Caller caller, UUID groupId, String upToValue) {
        context(caller, groupId);
        UUID upTo = ExchangeRules.uuid(upToValue, "Indiquez le dernier message lu (upTo).");
        return store.markRead(groupId, caller.id(), upTo);
    }

    /** « En train d'écrire » : aux autres membres, si l'appelant peut écrire. */
    void typing(Caller caller, UUID groupId) {
        Context context = context(caller, groupId);
        String refusal = writeRefusal(caller, context);
        if (refusal != null) throw HttpError.forbidden(refusal);
        extras.typing(context.members().stream().map(Member::memberId).toList(), false, GroupRules.conversation(groupId),
                caller.id());
    }

    /** Réaction sur un message de groupe : il doit exister (texte, ni supprimé ni masqué) et l'appelant y écrire. */
    void checkReaction(Caller caller, UUID messageId) {
        MessageRow row = store.message(messageId);
        if (row == null || row.isEvent() || row.deleted() || row.hidden()) throw HttpError.notFound("Ce message est introuvable.");
        Context context = context(caller, row.groupId());
        String refusal = writeRefusal(caller, context);
        if (refusal != null) throw HttpError.forbidden(refusal);
    }

    /** Suppression par son auteur, membre du groupe ; ses pièces jointes sont retirées chez Médias. */
    MessageRow deleteMessage(Caller caller, UUID messageId) {
        MessageRow row = store.message(messageId);
        if (row == null || row.isEvent() || !caller.id().equals(row.authorId())) throw HttpError.notFound("Ce message est introuvable.");
        context(caller, row.groupId());
        if (row.deleted()) return row;
        MessageRow deleted = store.delete(messageId, caller.id());
        files.remove(caller.id(), extras.dropAttachments(messageId));
        return deleted;
    }

    /** Membres d'un groupe d'après un de ses messages (signalement) : null si l'appelant n'en est pas membre. */
    MessageRow readableMessage(Caller caller, UUID messageId) {
        MessageRow row = store.message(messageId);
        if (row == null || row.isEvent()) return null;
        for (Member member : store.members(row.groupId())) if (member.memberId().equals(caller.id())) return row;
        return null;
    }

    // --- Accès ----------------------------------------------------------------------------------------------------

    /** Groupe vu par l'appelant : le groupe, ses membres, l'appelant parmi eux (404 pour un non-membre, sans rien révéler). */
    record Context(GroupRow group, List<Member> members, Member me) {
        Member owner() {
            return members.stream().filter(member -> GroupRules.OWNER.equals(member.role())).findFirst().orElse(null);
        }
    }

    Context context(Caller caller, UUID groupId) {
        GroupRow group = store.group(groupId);
        if (group == null) throw HttpError.notFound(GroupRules.NOT_FOUND);
        List<Member> members = store.members(groupId);
        Member me = members.stream().filter(member -> member.memberId().equals(caller.id())).findFirst().orElse(null);
        if (me == null) throw HttpError.notFound(GroupRules.NOT_FOUND);
        return new Context(group, members, me);
    }

    /** Groupe que l'appelant gère (propriétaire, administrateur), ni tenu ni fermé. */
    private Context managed(Caller caller, UUID groupId) {
        Context context = context(caller, groupId);
        if (context.group().managed()) throw HttpError.conflict(GroupRules.MANAGED);
        if (context.group().closed()) throw HttpError.conflict(GroupRules.CLOSED);
        if (!GroupRules.manages(context.me().role())) throw HttpError.forbidden(GroupRules.MANAGERS);
        return context;
    }

    /**
     * Raison pour laquelle l'appelant ne peut pas écrire (null : il peut) : groupe fermé ; groupe d'école quitté ; groupe
     * libre dont le propriétaire n'est plus un contact (professeur qui n'accompagne plus l'élève, camarade parti…).
     */
    private String writeRefusal(Caller caller, Context context) {
        GroupRow group = context.group();
        if (group.closed() || group.managed()) return GroupRules.writeRefusal(group.closed(), group.managed(), group.kind(), null, null, null);
        Member owner = context.owner();
        UUID ownerId = owner == null ? null : owner.memberId();
        if (GroupRules.SCHOOL.equals(group.kind())) {
            MemberRow membership = schools.membership(caller.id());
            Party me = new Party(caller.id(), caller.role(), membership, null, null);
            return GroupRules.writeRefusal(false, false, group.kind(), me, null, schools.school(group.refId()));
        }
        if (ownerId == null || ownerId.equals(caller.id())) return null;
        Person ownerPerson = exchanges.people(List.of(ownerId)).get(ownerId);
        String ownerRole = ownerPerson == null ? null : ownerPerson.role();
        Map<UUID, MemberRow> memberships = schools.memberships(List.of(caller.id(), ownerId));
        MemberRow mine = memberships.get(caller.id());
        MemberRow theirs = memberships.get(ownerId);
        SchoolRow school = mine != null && theirs != null && mine.schoolId().equals(theirs.schoolId())
                ? schools.school(mine.schoolId()) : null;
        Party me;
        Party them;
        if (caller.learner()) {
            Learner self = directory.learner(caller.id());
            me = new Party(caller.id(), caller.role(), mine, self.teacherId(), self.reviewerId());
            them = new Party(ownerId, ownerRole, theirs, null, null);
        } else {
            me = new Party(caller.id(), caller.role(), mine, null, null);
            Learner learner = ExchangeRules.LEARNER.equals(ownerRole) ? directory.learners(List.of(ownerId)).get(ownerId) : null;
            them = new Party(ownerId, ownerRole, theirs, learner == null ? null : learner.teacherId(),
                    learner == null ? null : learner.reviewerId());
        }
        return GroupRules.writeRefusal(false, false, group.kind(), me, them, school);
    }

    /** École où l'appelant est principal ou professeur actif (refValue : son identifiant, facultatif) ; 403 sinon. */
    private SchoolRow teachingSchool(Caller caller, String refValue) {
        MemberRow membership = schools.membership(caller.id());
        if (membership == null || !membership.active() || !membership.teacher()) throw HttpError.forbidden(GroupRules.SCHOOL_TEACHERS);
        if (refValue != null && !refValue.isBlank()
                && !membership.schoolId().equals(ExchangeRules.uuid(refValue, "École invalide."))) {
            throw HttpError.forbidden(GroupRules.SCHOOL_TEACHERS);
        }
        SchoolRow school = schools.school(membership.schoolId());
        if (school == null || !school.active()) throw HttpError.conflict(GroupRules.SCHOOL_PAUSED);
        return school;
    }

    // --- Formes ---------------------------------------------------------------------------------------------------

    private Map<UUID, Person> authors(Collection<MessageRow> rows) {
        Set<UUID> ids = new LinkedHashSet<>();
        for (MessageRow row : rows) {
            if (row.authorId() != null) ids.add(row.authorId());
            if (row.subjectId() != null) ids.add(row.subjectId());
        }
        return ids.isEmpty() ? new HashMap<>() : exchanges.people(ids);
    }

    /** Nom d'une personne pour l'appelant : un élève lit les autres élèves « Prénom N. », l'administration « L'équipe ». */
    static String name(Caller caller, Person person) {
        if (person == null || person.name() == null || person.name().isBlank()) return ExchangeRules.FORMER_MEMBER;
        if (caller.learner() && ExchangeRules.ADMIN.equals(person.role())) return ExchangeRules.TEAM_NAME;
        if (caller.learner() && ExchangeRules.LEARNER.equals(person.role()) && !person.id().equals(caller.id())) {
            return SchoolRules.shortName(person.name());
        }
        return person.name();
    }

    private GroupView summaryView(Caller caller, Summary summary, Map<UUID, Person> people) {
        GroupRow group = summary.group();
        LastGroupMessage last = null;
        if (summary.last() != null) {
            MessageRow row = summary.last();
            Person author = row.authorId() == null ? null : people.get(row.authorId());
            String preview = row.isEvent() ? ExchangeRules.clip(row.text(), ExchangeRules.PREVIEW) : row.deleted() ? ExchangeRules.DELETED_TEXT
                    : row.hidden() ? ExchangeRules.HIDDEN_TEXT
                    : row.text().isBlank() && row.attachmentCount() > 0 ? ExchangeRules.ATTACHMENT_TEXT : ExchangeRules.preview(row.text());
            last = new LastGroupMessage(row.id(), row.kind(), row.event(), row.authorId() == null ? null : name(caller, author),
                    row.subjectId() == null ? null : name(caller, people.get(row.subjectId())), preview,
                    MessageResource.instant(row.sentAt()), caller.id().equals(row.authorId()));
        }
        return new GroupView(group.id(), group.kind(), group.name(), group.photoUrl(), group.refId(), group.managed(),
                group.closed(), summary.role(), summary.members(), last, summary.unread(), MessageResource.instant(group.createdAt()));
    }

    private GroupMessage message(Caller caller, MessageRow row, Map<UUID, Person> people, List<Member> members,
                                 MessageRow quoted, List<MessageExtras.Reaction> reactions,
                                 List<MessageFiles.Attachment> attachments) {
        Person author = row.authorId() == null ? null : people.get(row.authorId());
        boolean mine = caller.id().equals(row.authorId());
        String text = row.deleted() ? "" : row.hidden() && !caller.admin() ? ExchangeRules.HIDDEN_TEXT : row.text();
        MessageResource.ReplyPreview reply = null;
        if (row.replyToId() != null) {
            if (quoted == null || quoted.deleted()) {
                reply = new MessageResource.ReplyPreview(row.replyToId(), null, "", true);
            } else {
                Person quotedAuthor = quoted.authorId() == null ? null : people.get(quoted.authorId());
                String quotedText = quoted.hidden() && !caller.admin() ? ExchangeRules.HIDDEN_TEXT : quoted.text();
                reply = new MessageResource.ReplyPreview(row.replyToId(), name(caller, quotedAuthor), ExchangeRules.preview(quotedText),
                        false);
            }
        }
        int readBy = 0;
        List<String> readers = new ArrayList<>();
        if (mine && !row.isEvent()) {
            Map<UUID, Person> memberPeople = null;
            for (Member member : members) {
                if (member.memberId().equals(caller.id()) || member.readUntil() == null || member.readUntil().isBefore(row.sentAt())) {
                    continue;
                }
                readBy++;
                if (readers.size() < MessageExtras.REACTION_NAMES) {
                    if (memberPeople == null) memberPeople = exchanges.people(members.stream().map(Member::memberId).toList());
                    readers.add(name(caller, memberPeople.get(member.memberId())));
                }
            }
        }
        return new GroupMessage(row.id(), row.kind(), row.event(), row.authorId(),
                row.authorId() == null ? null : name(caller, author), author == null ? null : author.role(),
                row.subjectId(), row.subjectId() == null ? null : name(caller, people.get(row.subjectId())), text,
                MessageResource.instant(row.sentAt()), mine, row.hidden(), row.deleted(), reply, reactions, readBy, readers,
                attachments);
    }

    private static Set<UUID> ids(List<String> values) {
        if (values == null) throw HttpError.badRequest(GroupRules.NOBODY);
        if (values.size() > GroupRules.MAX_SYNCED) throw HttpError.conflict(GroupRules.TOO_MANY);
        Set<UUID> ids = new LinkedHashSet<>();
        for (String value : values) ids.add(ExchangeRules.uuid(value, "Membre invalide."));
        return ids;
    }

    record Sent(GroupMessage message, boolean replay) {}

    /** Dernier message d'un groupe : texte (aperçu) ou événement (event, actorName, subjectName). */
    public record LastGroupMessage(UUID id, String kind, String event, String authorName, String subjectName, String preview,
                                   String sentAt, boolean mine) {}

    /**
     * Groupe vu par un membre : type, nom, image, référence (école, classe), tenu par un autre service (managed), fermé,
     * son rôle, le nombre de membres, le dernier message et ses non-lus.
     */
    public record GroupView(UUID id, String kind, String name, String photoUrl, UUID refId, boolean managed, boolean closed,
                            String role, int memberCount, LastGroupMessage lastMessage, int unread, String createdAt) {}

    /** Membre d'un groupe : role (owner, admin, member), accountRole (learner, teacher…), me (l'appelant). */
    public record MemberView(UUID id, String name, String photoUrl, String role, String accountRole, boolean me, String joinedAt) {}

    /** canManage : ajouter, retirer, renommer (propriétaire, administrateurs) ; canChangeRoles : propriétaire. */
    public record GroupDetail(GroupView group, List<MemberView> members, boolean canManage, boolean canChangeRoles,
                              boolean canWrite, String readOnlyReason) {}

    /**
     * Message d'un groupe : kind text ou event (event : created, added, removed, left, renamed, role, photo, closed ;
     * authorName : qui l'a fait, null pour un changement venu de la classe ou de l'école ; subjectName : le membre concerné ;
     * text : nouveau nom, nouveau rôle) ; readBy et readers (ses messages seulement) : membres qui l'ont lu.
     */
    public record GroupMessage(UUID id, String kind, String event, UUID authorId, String authorName, String authorRole,
                               UUID subjectId, String subjectName, String text, String sentAt, boolean mine, boolean hidden,
                               boolean deleted, MessageResource.ReplyPreview replyTo, List<MessageExtras.Reaction> reactions,
                               int readBy, List<String> readers, List<MessageFiles.Attachment> attachments) {}

    public record GroupPage(GroupView group, List<GroupMessage> messages, String nextBefore) {}
}
