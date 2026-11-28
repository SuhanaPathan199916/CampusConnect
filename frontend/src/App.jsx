   import { useEffect, useMemo, useState } from "react";
import "./App.css";

const API_URL = "https://campusconnect-tryf.onrender.com";

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...options.headers,
    },
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("Invalid response from backend.");
  }

  if (!response.ok) {
    throw new Error(data.message || data.error || `Request failed (${response.status})`);
  }
  return data;
}

// Group child complaints under their root complaint.
function groupAdminComplaints(complaints = []) {
  const groups = {};

  complaints.forEach((item) => {
    const rootId = item.common_issue_id || item.id;
    if (!groups[rootId]) groups[rootId] = [];
    groups[rootId].push(item);
  });

  return Object.entries(groups).map(([rootId, reports]) => {
    const root =
      reports.find((item) => Number(item.id) === Number(rootId)) || reports[0];

    const studentIds = new Set(
      reports
        .map((item) => item.student_id ?? item.student?.id ?? item.student_name)
        .filter((value) => value !== undefined && value !== null)
        .map(String)
    );

    return {
      ...root,
      id: Number(rootId),
      reports,
      totalReports: reports.length,
      affectedStudents: Math.max(
        studentIds.size,
        Number(root.affected_students || 0)
      ),
    };
  });
}

function StatusPill({ status }) {
  const value = status || "Pending";
  return (
    <span className={`status-pill ${value.toLowerCase().replaceAll(" ", "-")}`}>
      {value}
    </span>
  );
}

function App() {
  const [role, setRole] = useState("student");
  const [isRegister, setIsRegister] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("");
  const [user, setUser] = useState(null);
  const [activePage, setActivePage] = useState("dashboard");

  const [profile, setProfile] = useState({
    name: "",
    email: "",
    course: "",
    branch: "",
    study_year: "",
  });

  const [complaints, setComplaints] = useState([]);
  const [commonIssues, setCommonIssues] = useState([]);
  const [adminData, setAdminData] = useState({
    statistics: {},
    complaints: [],
  });

  const [complaintForm, setComplaintForm] = useState({
    title: "",
    description: "",
    location: "",
  });

  const [adminSearch, setAdminSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const showMessage = (text, type = "error") => {
    setMessage(text);
    setMessageType(type);
  };

  useEffect(() => {
    async function checkSession() {
      try {
        const data = await apiRequest("/api/me");
        if (data.user) {
          setUser(data.user);
          setProfile(data.user);
        }
      } catch {
        // No active session.
      }
    }
    checkSession();
  }, []);

  useEffect(() => {
    if (!user) return;

    if (user.role === "admin") {
      loadAdminDashboard();
    } else if (activePage === "dashboard" || activePage === "complaints") {
      loadStudentComplaints();
    } else if (activePage === "common") {
      loadCommonIssues();
    }
  }, [user, activePage]);

  const adminGroups = useMemo(
    () => groupAdminComplaints(adminData.complaints),
    [adminData.complaints]
  );

  const visibleAdminComplaints = useMemo(() => {
    const term = adminSearch.trim().toLowerCase();

    return adminData.complaints.filter((item) => {
      const matchesStatus =
        statusFilter === "All" ||
        (item.status || "Pending") === statusFilter;

      const searchable = [
        item.title,
        item.description,
        item.student_name,
        item.category,
        item.department,
        item.location,
      ]
        .join(" ")
        .toLowerCase();

      return matchesStatus && (!term || searchable.includes(term));
    });
  }, [adminData.complaints, adminSearch, statusFilter]);

  const visibleCommonGroups = useMemo(
    () => adminGroups.filter((group) => group.totalReports > 1),
    [adminGroups]
  );

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;

    setLoading(true);
    showMessage("");

    const form = event.currentTarget;
    const formData = new FormData(form);

    const details = {
      email: formData.get("email")?.trim(),
      password: formData.get("password"),
    };

    let endpoint;

    if (isRegister) {
      endpoint = "/api/student/register";
      details.name = formData.get("name")?.trim();
      details.course = formData.get("course");
      details.branch = formData.get("branch")?.trim();
      details.study_year = formData.get("study_year");
    } else {
      endpoint =
        role === "admin" ? "/api/admin/login" : "/api/student/login";
    }

    try {
      await apiRequest(endpoint, {
        method: "POST",
        body: JSON.stringify(details),
      });

      if (isRegister) {
        showMessage(
          "Registration successful! Please login with your account.",
          "success"
        );
        form.reset();
        setIsRegister(false);
      } else {
        const sessionData = await apiRequest("/api/me");

        if (!sessionData.user) {
          throw new Error("Login succeeded, but user details were not returned.");
        }

        setUser(sessionData.user);
        setProfile(sessionData.user);
        setActivePage("dashboard");
        showMessage("");
      }
    } catch (error) {
      showMessage(error.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function changeRole(newRole) {
    setRole(newRole);
    setIsRegister(false);
    showMessage("");
  }

  async function loadStudentComplaints() {
    setPageLoading(true);
    try {
      const data = await apiRequest("/api/student/complaints");
      setComplaints(data.complaints || []);
    } catch (error) {
      showMessage(error.message);
    } finally {
      setPageLoading(false);
    }
  }

  async function loadCommonIssues() {
    setPageLoading(true);
    try {
      const data = await apiRequest("/api/common-issues");
      setCommonIssues(data.common_issues || []);
    } catch (error) {
      showMessage(error.message);
    } finally {
      setPageLoading(false);
    }
  }

  async function loadAdminDashboard() {
    setPageLoading(true);
    try {
      const data = await apiRequest("/api/admin/dashboard");
      setAdminData({
        statistics: data.statistics || {},
        complaints: data.complaints || [],
      });
    } catch (error) {
      showMessage(error.message);
    } finally {
      setPageLoading(false);
    }
  }

  async function submitComplaint(event) {
    event.preventDefault();
    setSaving(true);
    showMessage("");

    try {
      const data = await apiRequest("/api/complaints", {
        method: "POST",
        body: JSON.stringify(complaintForm),
      });

      showMessage(
        data.message || "Complaint submitted successfully!",
        "success"
      );

      setComplaintForm({
        title: "",
        description: "",
        location: "",
      });

      await loadStudentComplaints();
      setActivePage("complaints");
    } catch (error) {
      showMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    showMessage("");

    try {
      await apiRequest("/api/student/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: profile.name,
          course: profile.course,
          branch: profile.branch,
          study_year: profile.study_year,
        }),
      });

      const data = await apiRequest("/api/me");
      setUser(data.user);
      setProfile(data.user);
      showMessage("Profile updated successfully!", "success");
    } catch (error) {
      showMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function supportComplaint(complaintId) {
    try {
      const data = await apiRequest(
        `/api/complaints/${complaintId}/support`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );

      showMessage(data.message || "You supported this issue!", "success");
      await loadCommonIssues();
    } catch (error) {
      showMessage(error.message);
    }
  }

  async function updateComplaint(complaintId, status, department) {
    try {
      await apiRequest(`/api/admin/complaints/${complaintId}`, {
        method: "PUT",
        body: JSON.stringify({ status, department }),
      });

      showMessage("Complaint status updated successfully!", "success");
      await loadAdminDashboard();
    } catch (error) {
      showMessage(error.message);
    }
  }

  async function logout() {
    try {
      await apiRequest("/api/logout", {
        method: "POST",
        body: JSON.stringify({}),
      });
    } catch (error) {
      console.error("Logout error:", error);
    }

    setUser(null);
    setProfile({
      name: "",
      email: "",
      course: "",
      branch: "",
      study_year: "",
    });
    setComplaints([]);
    setCommonIssues([]);
    setAdminData({ statistics: {}, complaints: [] });
    setActivePage("dashboard");
    setRole("student");
    setIsRegister(false);
    showMessage("You have logged out successfully.", "success");
  }

  const navigate = (page) => {
    setActivePage(page);
    showMessage("");
  };

  if (!user) {
    return (
      <div className="auth-shell">
        <header className="auth-topbar">
          <div className="brand">
            <span className="brand-mark">✦</span>
            <span>
              CAMPUS<span className="brand-accent">CONNECT</span>
            </span>
          </div>
          <span className="topbar-caption">SMART CAMPUS ISSUE PLATFORM</span>
        </header>

        <main className="auth-layout">
          <section className="auth-intro">
            <span className="eyebrow">
              <span className="eyebrow-dot" /> SMART CAMPUS • AI POWERED
            </span>

            <h1>
              Your Campus.
              <br />
              <span>Your Voice.</span>
            </h1>

            <p>
              A smarter way to report campus problems, identify common issues
              and make your college better.
            </p>

            <div className="intro-points">
              <div>
                <span>01</span>
                <div>
                  <b>Smart classification</b>
                  <small>Organise complaints by campus category</small>
                </div>
              </div>
              <div>
                <span>02</span>
                <div>
                  <b>Common issue tracking</b>
                  <small>See problems affecting multiple students</small>
                </div>
              </div>
              <div>
                <span>03</span>
                <div>
                  <b>Transparent resolution</b>
                  <small>Follow every complaint status</small>
                </div>
              </div>
            </div>
          </section>

          <section className="auth-card">
            <div className="auth-card-heading">
              <div className="auth-icon">✦</div>
              <h2>{isRegister ? "Create your account" : "Welcome back"}</h2>
              <p>
                {isRegister
                  ? "Join your campus community"
                  : "Sign in to your campus account"}
              </p>
            </div>

            <div className="role-switch">
              <button
                type="button"
                className={role === "student" ? "selected" : ""}
                onClick={() => changeRole("student")}
              >
                Student
              </button>
              <button
                type="button"
                className={role === "admin" ? "selected" : ""}
                onClick={() => changeRole("admin")}
              >
                Admin
              </button>
            </div>

            <form className="auth-form" onSubmit={handleSubmit}>
              {isRegister && role === "student" && (
                <>
                  <label>Full name</label>
                  <input
                    name="name"
                    placeholder="Enter your full name"
                    required
                  />

                  <label>Course</label>
                  <select name="course" defaultValue="" required>
                    <option value="" disabled>
                      Select course
                    </option>
                    <option>B.Tech</option>
                    <option>M.Tech</option>
                    <option>MBA</option>
                    <option>MCA</option>
                  </select>

                  <label>Branch / Department</label>
                  <input
                    name="branch"
                    placeholder="Example: Computer Science"
                    required
                  />

                  <label>Study year</label>
                  <select name="study_year" defaultValue="" required>
                    <option value="" disabled>
                      Select year
                    </option>
                    <option>1st Year</option>
                    <option>2nd Year</option>
                    <option>3rd Year</option>
                    <option>4th Year</option>
                  </select>
                </>
              )}

              <label>Email address</label>
              <input
                name="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                required
              />

              <label>Password</label>
              <input
                name="password"
                type="password"
                placeholder="Enter your password"
                autoComplete={
                  isRegister ? "new-password" : "current-password"
                }
                minLength={isRegister ? 8 : undefined}
                required
              />

              <button
                className="primary-button full-button"
                type="submit"
                disabled={loading}
              >
                {loading
                  ? "Please wait..."
                  : isRegister
                    ? "Create account →"
                    : "Sign in →"}
              </button>
            </form>

            {message && (
              <p role="alert" className={`notice ${messageType}`}>
                {message}
              </p>
            )}

            {role === "student" && (
              <p className="auth-toggle">
                {isRegister ? "Already registered?" : "New student?"}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegister(!isRegister);
                    showMessage("");
                  }}
                >
                  {isRegister ? " Sign in" : " Create account"}
                </button>
              </p>
            )}
          </section>
        </main>

        <footer className="auth-footer">
          © 2026 CampusConnect · Smart Campus Issue Platform
        </footer>
      </div>
    );
  }

  const isAdmin = user.role === "admin";

  const studentPending = complaints.filter(
    (item) => item.status === "Pending"
  ).length;

  const studentProgress = complaints.filter(
    (item) => item.status === "In Progress"
  ).length;

  const studentResolved = complaints.filter(
    (item) => item.status === "Resolved"
  ).length;

  const stats = adminData.statistics || {};

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>
            CAMPUS<span className="brand-accent">CONNECT</span>
          </span>
        </div>

        <div className="topbar-right">
          <span className="topbar-caption">SMART CAMPUS PLATFORM</span>

          <div className="user-chip">
            <span className="avatar">
              {(user.name || "U").charAt(0).toUpperCase()}
            </span>
            <span>
              <b>{user.name}</b>
              <small>
                {isAdmin ? "Campus administrator" : "Student account"}
              </small>
            </span>
          </div>

          <button className="logout-button" onClick={logout}>
            Log out <span>↗</span>
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-label">
            {isAdmin ? "ADMINISTRATION" : "STUDENT PORTAL"}
          </div>

          <div className="nav-group">
            <button
              className={`nav-link ${activePage === "dashboard" ? "active" : ""}`}
              onClick={() => navigate("dashboard")}
            >
              <span className="nav-icon">⌂</span>
              Dashboard
            </button>

            {isAdmin ? (
              <>
                <button
                  className={`nav-link ${activePage === "complaints" ? "active" : ""}`}
                  onClick={() => navigate("complaints")}
                >
                  <span className="nav-icon">▤</span>
                  All complaints
                  <span className="nav-count">
                    {adminData.complaints.length}
                  </span>
                </button>

                <button
                  className={`nav-link ${activePage === "common" ? "active" : ""}`}
                  onClick={() => navigate("common")}
                >
                  <span className="nav-icon">◎</span>
                  Common issues
                  <span className="nav-count">
                    {visibleCommonGroups.length}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  className={`nav-link ${activePage === "profile" ? "active" : ""}`}
                  onClick={() => navigate("profile")}
                >
                  <span className="nav-icon">◉</span>
                  My profile
                </button>

                <button
                  className={`nav-link ${activePage === "submit" ? "active" : ""}`}
                  onClick={() => navigate("submit")}
                >
                  <span className="nav-icon">＋</span>
                  Submit complaint
                </button>

                <button
                  className={`nav-link ${activePage === "complaints" ? "active" : ""}`}
                  onClick={() => navigate("complaints")}
                >
                  <span className="nav-icon">▤</span>
                  My complaints
                </button>

                <button
                  className={`nav-link ${activePage === "common" ? "active" : ""}`}
                  onClick={() => navigate("common")}
                >
                  <span className="nav-icon">◎</span>
                  Common issues
                </button>
              </>
            )}
          </div>

          <div className="sidebar-bottom">
            <div className="help-card">
              <div className="help-spark">✦</div>
              <b>Make campus better</b>
              <p>
                Every report helps create a better learning environment.
              </p>
            </div>
            <div className="sidebar-foot">
              CAMPUSCONNECT <span>v1.0</span>
            </div>
          </div>
        </aside>

        <main className="main-content">
          <div className="page-heading">
            <div>
              <div className="breadcrumb">
                CAMPUSCONNECT <span>/</span> {activePage.toUpperCase()}
              </div>

              <h1>
                {isAdmin
                  ? activePage === "common"
                    ? "Common campus issues"
                    : activePage === "complaints"
                      ? "All complaints"
                      : "Admin overview"
                  : activePage === "profile"
                    ? "My profile"
                    : activePage === "submit"
                      ? "Submit a complaint"
                      : activePage === "complaints"
                        ? "My complaints"
                        : activePage === "common"
                          ? "Common campus issues"
                          : `Welcome, ${user.name}`}
              </h1>

              <p>
                {isAdmin
                  ? "Review reports, identify repeated problems and track campus resolution."
                  : "Your voice matters. Help us improve your campus."}
              </p>
            </div>

            <button
              className="refresh-button"
              onClick={
                isAdmin
                  ? loadAdminDashboard
                  : activePage === "common"
                    ? loadCommonIssues
                    : loadStudentComplaints
              }
            >
              ↻ <span>Refresh</span>
            </button>
          </div>

          {message && (
            <p role="alert" className={`notice page-notice ${messageType}`}>
              {message}
            </p>
          )}

          {pageLoading && (
            <div className="loading-line">
              <span /> Loading latest information...
            </div>
          )}

          {/* ADMIN DASHBOARD */}
          {isAdmin && activePage === "dashboard" && (
            <>
              <section className="hero-banner">
                <div>
                  <span className="banner-kicker">CAMPUS OPERATIONS</span>
                  <h2>
                    Good to see you, {user.name?.split(" ")[0]} <span>✦</span>
                  </h2>
                  <p>Here’s what’s happening across your campus today.</p>
                </div>
                <div className="banner-art">
                  <span>✦</span>
                  <i>◈</i>
                  <b>CC</b>
                </div>
              </section>

              <section className="stats-grid">
                <div className="stat-tile purple-tile">
                  <div className="stat-top">
                    <span>Total complaints</span>
                    <span className="stat-icon">▤</span>
                  </div>
                  <strong>{stats.total ?? adminData.complaints.length}</strong>
                  <small>All submitted reports</small>
                </div>

                <div className="stat-tile amber-tile">
                  <div className="stat-top">
                    <span>Pending</span>
                    <span className="stat-icon">◷</span>
                  </div>
                  <strong>
                    {stats.pending ??
                      adminData.complaints.filter((x) => x.status === "Pending").length}
                  </strong>
                  <small>Awaiting attention</small>
                </div>

                <div className="stat-tile blue-tile">
                  <div className="stat-top">
                    <span>In progress</span>
                    <span className="stat-icon">↗</span>
                  </div>
                  <strong>
                    {stats.in_progress ??
                      adminData.complaints.filter((x) => x.status === "In Progress").length}
                  </strong>
                  <small>Currently being handled</small>
                </div>

                <div className="stat-tile green-tile">
                  <div className="stat-top">
                    <span>Resolved</span>
                    <span className="stat-icon">✓</span>
                  </div>
                  <strong>
                    {stats.resolved ??
                      adminData.complaints.filter((x) => x.status === "Resolved").length}
                  </strong>
                  <small>Successfully closed</small>
                </div>
              </section>

              <div className="content-grid">
                <section className="panel status-panel">
                  <div className="panel-title">
                    <div>
                      <span className="section-kicker">OVERVIEW</span>
                      <h2>Complaint status</h2>
                    </div>
                    <span className="panel-icon">◉</span>
                  </div>

                  <div className="status-summary">
                    <div
                      className="donut"
                      style={{
                        "--pending": `${
                          Number(stats.total || adminData.complaints.length)
                            ? (Number(stats.pending || 0) /
                                Number(stats.total || adminData.complaints.length)) *
                              100
                            : 0
                        }%`,
                        "--progress": `${
                          Number(stats.total || adminData.complaints.length)
                            ? (Number(stats.in_progress || 0) /
                                Number(stats.total || adminData.complaints.length)) *
                              100
                            : 0
                        }%`,
                      }}
                    >
                      <div>
                        <strong>{stats.total ?? adminData.complaints.length}</strong>
                        <small>Reports</small>
                      </div>
                    </div>

                    <div className="legend">
                      <div>
                        <i className="legend-dot pending-dot" />
                        <span>Pending</span>
                        <b>{stats.pending ?? 0}</b>
                      </div>
                      <div>
                        <i className="legend-dot progress-dot" />
                        <span>In progress</span>
                        <b>{stats.in_progress ?? 0}</b>
                      </div>
                      <div>
                        <i className="legend-dot resolved-dot" />
                        <span>Resolved</span>
                        <b>{stats.resolved ?? 0}</b>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="panel common-preview">
                  <div className="panel-title">
                    <div>
                      <span className="section-kicker">REPEATED REPORTS</span>
                      <h2>Common issues</h2>
                    </div>
                    <button
                      className="text-link"
                      onClick={() => navigate("common")}
                    >
                      View all →
                    </button>
                  </div>

                  {visibleCommonGroups.length ? (
                    visibleCommonGroups.slice(0, 3).map((group) => (
                      <div className="mini-issue" key={group.id}>
                        <div className="issue-symbol">◎</div>
                        <div className="mini-issue-text">
                          <b>{group.title}</b>
                          <small>
                            {group.category || "Other"} · {group.totalReports} reports
                          </small>
                        </div>
                        <span className="issue-number">{group.totalReports}</span>
                      </div>
                    ))
                  ) : (
                    <div className="empty-compact">
                      No repeated complaints found yet. When similar reports
                      are grouped, they will appear here.
                    </div>
                  )}
                </section>
              </div>

              <section className="panel table-panel">
                <div className="panel-title">
                  <div>
                    <span className="section-kicker">LATEST ACTIVITY</span>
                    <h2>Recent complaints</h2>
                  </div>
                  <button
                    className="text-link"
                    onClick={() => navigate("complaints")}
                  >
                    Manage all →
                  </button>
                </div>

                <ComplaintTable
                  complaints={adminData.complaints.slice(0, 5)}
                  onUpdate={updateComplaint}
                />
              </section>
            </>
          )}

          {/* ADMIN: ALL COMPLAINTS */}
          {isAdmin && activePage === "complaints" && (
            <section className="panel table-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">CAMPUS REPORTS</span>
                  <h2>Manage complaints</h2>
                  <p className="panel-subtitle">
                    Search reports and update their resolution status.
                  </p>
                </div>
                <span className="total-chip">
                  {adminData.complaints.length} reports
                </span>
              </div>

              <div className="toolbar">
                <div className="search-box">
                  <span>⌕</span>
                  <input
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    placeholder="Search title, student, category..."
                  />
                </div>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option>All</option>
                  <option>Pending</option>
                  <option>In Progress</option>
                  <option>Resolved</option>
                </select>
              </div>

              <ComplaintTable
                complaints={visibleAdminComplaints}
                onUpdate={updateComplaint}
              />
            </section>
          )}

          {/* ADMIN: COMMON ISSUES */}
          {isAdmin && activePage === "common" && (
            <section className="panel table-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">NLP / ISSUE GROUPING</span>
                  <h2>Common issue groups</h2>
                  <p className="panel-subtitle">
                    Complaints connected to the same root issue are shown together.
                  </p>
                </div>
                <span className="total-chip">
                  {visibleCommonGroups.length} groups
                </span>
              </div>

              {visibleCommonGroups.length ? (
                <div className="common-group-list">
                  {visibleCommonGroups.map((group) => (
                    <article className="common-group-card" key={group.id}>
                      <div className="group-card-top">
                        <div className="issue-symbol large">◎</div>

                        <div className="group-main">
                          <div className="group-tags">
                            <span className="category-tag">
                              {group.category || "Other"}
                            </span>
                            <StatusPill status={group.status} />
                          </div>

                          <h3>{group.title}</h3>
                          <p>{group.ai_summary || group.description}</p>
                        </div>

                        <div className="report-count">
                          <strong>{group.totalReports}</strong>
                          <small>reports</small>
                        </div>
                      </div>

                      <div className="group-details">
                        <span>⌖ {group.location || "Location not specified"}</span>
                        <span>
                          ▣ {group.department || "Department not assigned"}
                        </span>
                        <span>♙ {group.affectedStudents} affected students</span>
                      </div>

                      <div className="group-reports">
                        <b>Reports in this group</b>

                        {group.reports.map((report) => (
                          <div className="group-report-row" key={report.id}>
                            <span>{report.title}</span>
                            <small>
                              {report.student_name ||
                                report.student?.name ||
                                "Student"}
                            </small>
                            <StatusPill status={report.status} />
                          </div>
                        ))}
                      </div>

                      <div className="group-admin-action">
                        <label>Update group status</label>
                        <select
                          value={group.status || "Pending"}
                          onChange={(e) =>
                            updateComplaint(
                              group.id,
                              e.target.value,
                              group.department || "Student Affairs"
                            )
                          }
                        >
                          <option>Pending</option>
                          <option>In Progress</option>
                          <option>Resolved</option>
                        </select>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-icon">◎</div>
                  <h3>No common issues yet</h3>
                  <p>
                    When two or more complaints are grouped under the same
                    issue, they will appear here.
                  </p>
                  <p className="empty-hint">
                    Submit similar complaints from different student accounts
                    to test the grouping feature.
                  </p>
                </div>
              )}
            </section>
          )}

          {/* STUDENT DASHBOARD */}
          {!isAdmin && activePage === "dashboard" && (
            <>
              <section className="hero-banner student-banner">
                <div>
                  <span className="banner-kicker">YOUR CAMPUS, YOUR VOICE</span>
                  <h2>
                    Welcome back, {user.name?.split(" ")[0]} <span>✦</span>
                  </h2>
                  <p>
                    Track your reports and help make your campus better.
                  </p>
                  <button
                    className="banner-button"
                    onClick={() => navigate("submit")}
                  >
                    ＋ Submit a complaint
                  </button>
                </div>
                <div className="banner-art">
                  <span>✦</span>
                  <i>◈</i>
                  <b>CC</b>
                </div>
              </section>

              <section className="stats-grid student-stats">
                <div className="stat-tile purple-tile">
                  <div className="stat-top">
                    <span>My complaints</span>
                    <span className="stat-icon">▤</span>
                  </div>
                  <strong>{complaints.length}</strong>
                  <small>Total reports submitted</small>
                </div>

                <div className="stat-tile amber-tile">
                  <div className="stat-top">
                    <span>Pending</span>
                    <span className="stat-icon">◷</span>
                  </div>
                  <strong>{studentPending}</strong>
                  <small>Awaiting attention</small>
                </div>

                <div className="stat-tile blue-tile">
                  <div className="stat-top">
                    <span>In progress</span>
                    <span className="stat-icon">↗</span>
                  </div>
                  <strong>{studentProgress}</strong>
                  <small>Being handled</small>
                </div>

                <div className="stat-tile green-tile">
                  <div className="stat-top">
                    <span>Resolved</span>
                    <span className="stat-icon">✓</span>
                  </div>
                  <strong>{studentResolved}</strong>
                  <small>Completed reports</small>
                </div>
              </section>

              <section className="panel table-panel">
                <div className="panel-title">
                  <div>
                    <span className="section-kicker">YOUR ACTIVITY</span>
                    <h2>My recent complaints</h2>
                  </div>
                  <button
                    className="text-link"
                    onClick={() => navigate("complaints")}
                  >
                    View all →
                  </button>
                </div>
                <StudentComplaintList complaints={complaints.slice(0, 4)} />
              </section>
            </>
          )}

          {/* STUDENT PROFILE */}
          {!isAdmin && activePage === "profile" && (
            <section className="panel form-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">ACCOUNT DETAILS</span>
                  <h2>My student profile</h2>
                  <p className="panel-subtitle">
                    Keep your academic information up to date.
                  </p>
                </div>
              </div>

              <form className="dashboard-form" onSubmit={saveProfile}>
                <label>Full name</label>
                <input
                  value={profile.name || ""}
                  onChange={(e) =>
                    setProfile({ ...profile, name: e.target.value })
                  }
                  required
                />

                <label>Email address</label>
                <input value={profile.email || ""} disabled />

                <div className="form-row">
                  <div>
                    <label>Course</label>
                    <select
                      value={profile.course || ""}
                      onChange={(e) =>
                        setProfile({ ...profile, course: e.target.value })
                      }
                      required
                    >
                      <option value="">Select course</option>
                      <option>B.Tech</option>
                      <option>M.Tech</option>
                      <option>MBA</option>
                      <option>MCA</option>
                    </select>
                  </div>

                  <div>
                    <label>Study year</label>
                    <select
                      value={profile.study_year || ""}
                      onChange={(e) =>
                        setProfile({ ...profile, study_year: e.target.value })
                      }
                      required
                    >
                      <option value="">Select year</option>
                      <option>1st Year</option>
                      <option>2nd Year</option>
                      <option>3rd Year</option>
                      <option>4th Year</option>
                    </select>
                  </div>
                </div>

                <label>Branch / Department</label>
                <input
                  value={profile.branch || ""}
                  onChange={(e) =>
                    setProfile({ ...profile, branch: e.target.value })
                  }
                  required
                />

                <button className="primary-button" disabled={saving}>
                  {saving ? "Saving..." : "Save profile"}
                </button>
              </form>
            </section>
          )}

          {/* STUDENT SUBMIT COMPLAINT */}
          {!isAdmin && activePage === "submit" && (
            <section className="panel form-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">REPORT A CAMPUS PROBLEM</span>
                  <h2>Submit a complaint</h2>
                  <p className="panel-subtitle">
                    Describe the issue clearly so the college team can take action.
                  </p>
                </div>
              </div>

              <form className="dashboard-form" onSubmit={submitComplaint}>
                <label>Complaint title</label>
                <input
                  placeholder="Example: Wi-Fi not working in library"
                  value={complaintForm.title}
                  onChange={(e) =>
                    setComplaintForm({
                      ...complaintForm,
                      title: e.target.value,
                    })
                  }
                  required
                />

                <label>Complaint description</label>
                <textarea
                  rows="6"
                  placeholder="Explain what happened, where it happened and how it affects students..."
                  value={complaintForm.description}
                  onChange={(e) =>
                    setComplaintForm({
                      ...complaintForm,
                      description: e.target.value,
                    })
                  }
                  required
                />

                <label>Location</label>
                <input
                  placeholder="Example: Library, Block A, Room 201"
                  value={complaintForm.location}
                  onChange={(e) =>
                    setComplaintForm({
                      ...complaintForm,
                      location: e.target.value,
                    })
                  }
                />

                <div className="form-tip">
                  <span>✦</span>
                  The system will classify your complaint and may group it
                  with similar reports.
                </div>

                <button className="primary-button" disabled={saving}>
                  {saving ? "Submitting..." : "Submit complaint →"}
                </button>
              </form>
            </section>
          )}

          {/* STUDENT COMPLAINTS */}
          {!isAdmin && activePage === "complaints" && (
            <section className="panel table-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">YOUR SUBMISSIONS</span>
                  <h2>My complaints</h2>
                </div>
                <span className="total-chip">{complaints.length} reports</span>
              </div>
              <StudentComplaintList complaints={complaints} />
            </section>
          )}

          {/* STUDENT COMMON ISSUES */}
          {!isAdmin && activePage === "common" && (
            <section className="panel table-panel">
              <div className="panel-title">
                <div>
                  <span className="section-kicker">COMMUNITY REPORTS</span>
                  <h2>Common campus issues</h2>
                  <p className="panel-subtitle">
                    Support an issue to show that other students are affected too.
                  </p>
                </div>
                <span className="total-chip">
                  {commonIssues.length} issues
                </span>
              </div>

              {commonIssues.length ? (
                <div className="common-group-list">
                  {commonIssues.map((item) => (
                    <article
                      className="common-group-card student-common-card"
                      key={item.id}
                    >
                      <div className="group-card-top">
                        <div className="issue-symbol large">◎</div>

                        <div className="group-main">
                          <div className="group-tags">
                            <span className="category-tag">
                              {item.category || "Other"}
                            </span>
                            <StatusPill status={item.status} />
                          </div>

                          <h3>{item.title}</h3>
                          <p>{item.ai_summary || item.description}</p>
                        </div>

                        <div className="report-count">
                          <strong>
                            {item.report_count || item.affected_students || 0}
                          </strong>
                          <small>reports</small>
                        </div>
                      </div>

                      <div className="group-details">
                        <span>⌖ {item.location || "Location not specified"}</span>
                        <span>♙ {item.affected_students ?? 0} affected students</span>
                        <span>♡ {item.support_count ?? 0} supporters</span>
                      </div>

                      <button
                        className="primary-button support-button"
                        onClick={() => supportComplaint(item.id)}
                      >
                        ♡ Support this issue
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <div className="empty-icon">◎</div>
                  <h3>No common issues available yet</h3>
                  <p>
                    Common issues appear when similar complaints are reported
                    by multiple students.
                  </p>
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      <footer className="app-footer">
        © 2026 CampusConnect <span>·</span> Smart Campus Issue Platform
      </footer>
    </div>
  );
}

function ComplaintTable({ complaints, onUpdate }) {
  if (!complaints.length) {
    return (
      <div className="empty-state compact-empty">
        <div className="empty-icon">▤</div>
        <h3>No complaints found</h3>
        <p>Try changing your search or status filter.</p>
      </div>
    );
  }

  return (
    <div className="complaint-table-wrap">
      <table className="complaint-table">
        <thead>
          <tr>
            <th>COMPLAINT</th>
            <th>STUDENT</th>
            <th>DEPARTMENT</th>
            <th>STATUS</th>
            <th>UPDATE STATUS</th>
          </tr>
        </thead>

        <tbody>
          {complaints.map((item) => (
            <tr key={item.id}>
              <td>
                <div className="table-complaint-title">{item.title}</div>
                <small className="table-muted">
                  {item.category || "Other"} ·{" "}
                  {item.location || "Location not specified"}
                </small>
                {item.ai_summary && (
                  <small className="table-summary">{item.ai_summary}</small>
                )}
              </td>

              <td>{item.student_name || item.student?.name || "Student"}</td>
              <td>{item.department || "Not assigned"}</td>
              <td>
                <StatusPill status={item.status} />
              </td>
              <td>
                <select
                  className="status-select"
                  aria-label={`Update status for ${item.title}`}
                  value={item.status || "Pending"}
                  onChange={(e) =>
                    onUpdate(
                      item.id,
                      e.target.value,
                      item.department || "Student Affairs"
                    )
                  }
                >
                  <option>Pending</option>
                  <option>In Progress</option>
                  <option>Resolved</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StudentComplaintList({ complaints }) {
  if (!complaints.length) {
    return (
      <div className="empty-state compact-empty">
        <div className="empty-icon">▤</div>
        <h3>No complaints submitted</h3>
        <p>When you submit a campus complaint, it will appear here.</p>
      </div>
    );
  }

  return (
    <div className="student-complaint-list">
      {complaints.map((item) => (
        <article className="student-complaint" key={item.id}>
          <div className="student-complaint-head">
            <div>
              <h3>{item.title}</h3>
              <small>
                {item.category || "Other"} · {item.department || "Not assigned"}
              </small>
            </div>
            <StatusPill status={item.status} />
          </div>

          <p>{item.ai_summary || item.description}</p>

          <div className="student-complaint-foot">
            <span>⌖ {item.location || "Location not specified"}</span>
            <span>♡ {item.support_count ?? 0} supporters</span>
          </div>
        </article>
      ))}
    </div>
  );
}

export default App;            