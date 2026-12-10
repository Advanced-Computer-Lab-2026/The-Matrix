const posterBase = import.meta.env.BASE_URL + "event-posters/";

export function sampleEvents(usherJob) {
  const inDays = (days, time) => {
    const day = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    return day + "T" + time + ":00.000Z";
  };
  return [
    {
      _id: "sample-event-open-day", title: "Campus Open Day", organizer: "Admissions",
      description: [
        "Spend a morning on campus with Admissions and student ambassadors. The guided tour starts at the main entrance and visits teaching labs, the library, and student spaces. Ask the ambassadors about a typical week, study groups, and how they got involved in campus life.",
        "After the tour, faculty will be available for informal conversations about programmes and first-year courses. Bring a short list of questions about the subjects you want to explore. Families and guests can join the tour and the faculty conversations.",
        "If you arrive after the first group has left, check in at the Admissions welcome desk for the next departure. Wear comfortable shoes and allow extra time to reach the main entrance.",
      ].join("\n\n"),
      location: "Main campus", startsAt: inDays(12, "08:00"), endsAt: inDays(12, "12:00"),
      audience: "everyone", postLayout: "description_first", posterSrc: posterBase + "campus-open-day.jpg", usherJob: usherJob._id,
    },
    {
      _id: "sample-event-coding-lab", title: "Creative Coding Lab", organizer: "Computing Society",
      description: [
        "The Computing Society is running a hands-on workshop on making visual art with code. We’ll start with a short demonstration of how repeating shapes, colour, and simple rules can produce a pattern. Then you’ll work from a starter sketch and change it into a design of your own.",
        "During the second half, mentors will help you experiment with animation, randomness, or interaction. We’ll finish by sharing a few sketches and showing how to export your work as an image. The workshop is open to students from any major, and beginners are welcome.",
        "Bring a laptop and charger. A current browser is enough to follow along. If you’ve never written code before, arrive a few minutes early and a mentor can help you open the starter sketch.",
      ].join("\n\n"),
      location: "Computing Lab 2", startsAt: inDays(5, "11:00"), endsAt: inDays(5, "13:00"),
      audience: "students", posterSrc: posterBase + "creative-coding-lab.jpg",
    },
    {
      _id: "sample-event-library-tour", title: "Library Orientation", organizer: "University Library",
      description: [
        "Join the library team for a walk through the quiet study areas, group workrooms, and help desks. The tour begins at the library entrance and includes time to ask which spaces suit individual work, group projects, and online meetings.",
        "After the tour, a librarian will demonstrate how to look up a book, check whether it’s available, and find journals and databases through the library’s online resources. Bring a course reading list or a topic you’re researching if you’d like help finding a specific resource.",
        "Bring your student ID if you want to ask about borrowing or try accessing your account. You can drop in at the advertised start time.",
      ].join("\n\n"),
      location: "University Library", startsAt: inDays(15, "10:00"), endsAt: inDays(15, "11:00"),
      audience: "everyone",
    },
    {
      _id: "sample-event-clubs-fair", title: "Student Clubs Fair", organizer: "Student Life",
      description: [
        "Student Life is bringing campus clubs together in the student commons. Visit the tables at your own pace to meet students working on projects in technology, arts, community service, and sports. Several clubs will run short demonstrations throughout the fair.",
        "Ask club members what a typical meeting looks like, how much time members commit, and whether there are beginner roles or upcoming tryouts. Some groups will have an interest list where you can leave your details for their next meeting.",
        "Drop in between classes, or set aside half an hour to see several tables. You can come with friends or on your own.",
      ].join("\n\n"),
      location: "Student commons", startsAt: inDays(19, "09:00"), endsAt: inDays(19, "12:30"),
      audience: "everyone", posterSrc: posterBase + "student-clubs-fair.jpg",
    },
  ].map((event) => ({ postLayout: "poster_first", ...event, status: "Published", hasPoster: Boolean(event.posterSrc) }));
}

export function sampleEventsRequest(db, route, params, role, method = "GET") {
  db.eventFavorites ??= {};
  const favorites = db.eventFavorites[role] ??= [];
  const today = new Date().toISOString().slice(0, 10);
  const events = db.events.filter((event) => role !== "advisor" || event.audience === "everyone");
  const present = ({ usherJob, ...event }) => {
    const job = db.jobs.find((item) => item._id === usherJob && item.type === "event_usher");
    const open = Boolean(job && job.status === "Open" && job.deadline.slice(0, 10) >= today);
    return { ...event, isFavorite: favorites.includes(event._id), usherHiring: usherJob && role !== "advisor" ? { open, jobId: open ? job._id : null } : null };
  };

  if (route.endsWith("/favorite")) {
    const event = events.find((item) => route === `/events/${item._id}/favorite`);
    if (!event) throw new Error("Event not found.");
    const isFavorite = method === "PUT";
    db.eventFavorites[role] = favorites.filter((id) => id !== event._id);
    if (isFavorite) db.eventFavorites[role].push(event._id);
    return { eventId: event._id, isFavorite };
  }

  if (route !== "/events") {
    const event = events.find((item) => route === `/events/${item._id}`);
    if (!event) throw new Error("Event not found.");
    return { event: present(event) };
  }

  const past = params.get("view") === "past";
  const now = new Date().toISOString();
  return {
    events: events.filter((event) => params.get("view") === "favorites"
      ? favorites.includes(event._id) : past ? event.endsAt < now : event.endsAt >= now)
      .sort((a, b) => past ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt))
      .map(present),
  };
}
