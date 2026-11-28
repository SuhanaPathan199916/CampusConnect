
import os
import re
from functools import wraps

from dotenv import load_dotenv
from flask import Flask, request, jsonify, session
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from extensions import db
from models import User, Complaint, ComplaintSupport
from ai_engine import classify_complaint, generate_summary


# ==================================================
# 1. APPLICATION CONFIGURATION
# ==================================================


load_dotenv()

app = Flask(__name__)

# Secret key
app.config["SECRET_KEY"] = os.getenv(
    "SECRET_KEY",
    "campus-development-secret-key-change-before-deployment"
)

# Database configuration
app.config["SQLALCHEMY_DATABASE_URI"] = os.getenv(
    "DATABASE_URL",
    "sqlite:///campus_issues.db"
)
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

# Session configuration
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = os.getenv(
    "SESSION_COOKIE_SAMESITE", "Lax"
)
app.config["SESSION_COOKIE_SECURE"] = (
    os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true"
)

# Initialize database
db.init_app(app)

# CORS configuration
frontend_url = os.getenv("FRONTEND_URL", "").rstrip("/")

allowed_origins = [
    f"http://localhost:{port}"
    for port in range(5173, 5181)
] + [
    f"http://127.0.0.1:{port}"
    for port in range(5173, 5181)
]

if frontend_url:
    allowed_origins.append(frontend_url)

CORS(
    app,
    origins=allowed_origins,
    supports_credentials=True,
    allow_headers=["Content-Type"],
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
)



# ==================================================
# 2. LOGIN AUTHENTICATION
# ==================================================

def login_required(role=None):

    def decorator(function):

        @wraps(function)
        def wrapper(*args, **kwargs):

            if not session.get("user_id"):
                return jsonify({
                    "message": "Please login first."
                }), 401

            if role and session.get("role") != role:
                return jsonify({
                    "message": "You are not authorized."
                }), 403

            return function(*args, **kwargs)

        return wrapper

    return decorator


# ==================================================
# 3. COMMON COMPLAINT GROUPING
# ==================================================

SIMILARITY_THRESHOLD = 0.35


def normalize_location(location):
    """Normalize location text before comparing locations."""

    if not location:
        return ""

    return re.sub(
        r"\s+",
        " ",
        location.strip().lower()
    )


def find_matching_complaint(title, description, category, location):
    """
    Compare a new complaint with existing root complaints.
    Return the matching root complaint ID or None.
    """

    existing_complaints = Complaint.query.filter_by(
        category=category,
        common_issue_id=None
    ).order_by(
        Complaint.created_at.desc()
    ).all()

    new_text = f"{title} {description}".strip()
    new_location = normalize_location(location)

    best_match_id = None
    best_similarity = 0.0

    for existing in existing_complaints:

        old_location = normalize_location(existing.location)

        # Do not group complaints from different known locations.
        if (
            old_location
            and new_location
            and old_location != new_location
        ):
            continue

        old_text = (
            f"{existing.title} {existing.description}"
        ).strip()

        try:
            vectorizer = TfidfVectorizer(
                stop_words="english",
                ngram_range=(1, 2),
                sublinear_tf=True
            )

            vectors = vectorizer.fit_transform([
                old_text,
                new_text
            ])

            similarity = float(
                cosine_similarity(
                    vectors[0:1],
                    vectors[1:2]
                )[0][0]
            )

            if similarity > best_similarity:
                best_similarity = similarity
                best_match_id = existing.id

        except ValueError:
            continue

    if best_similarity >= SIMILARITY_THRESHOLD:
        return best_match_id

    return None


def get_root_complaint(complaint):
    """Find the main complaint belonging to a group."""

    if complaint.common_issue_id:
        root = db.session.get(
            Complaint,
            complaint.common_issue_id
        )

        if root:
            return root

    return complaint


def get_group_complaints(root_id):
    """Get the main complaint and all complaints grouped under it."""

    return Complaint.query.filter(
        (Complaint.id == root_id) |
        (Complaint.common_issue_id == root_id)
    ).all()


def get_group_student_count(root_id):
    """
    Count unique students who reported or supported
    the common complaint.
    """

    group_complaints = get_group_complaints(root_id)

    student_ids = {
        complaint.student_id
        for complaint in group_complaints
    }

    complaint_ids = [
        complaint.id
        for complaint in group_complaints
    ]

    if complaint_ids:
        supports = ComplaintSupport.query.filter(
            ComplaintSupport.complaint_id.in_(complaint_ids)
        ).all()

        student_ids.update(
            support.student_id
            for support in supports
        )

    return len(student_ids)


def get_group_support_count(root_id):
    """Count unique supporters who did not submit a report in the group."""

    group_complaints = get_group_complaints(root_id)

    reporter_ids = {
        complaint.student_id
        for complaint in group_complaints
    }

    complaint_ids = [
        complaint.id
        for complaint in group_complaints
    ]

    if not complaint_ids:
        return 0

    supports = ComplaintSupport.query.filter(
        ComplaintSupport.complaint_id.in_(complaint_ids)
    ).all()

    supporter_ids = {
        support.student_id
        for support in supports
    }

    return len(supporter_ids - reporter_ids)


# ==================================================
# 4. HOME API
# ==================================================

@app.route("/", methods=["GET"])
def home():

    return jsonify({
        "message": "Campus Issue Platform API is running"
    }), 200


# ==================================================
# 5. STUDENT REGISTRATION
# ==================================================

@app.route("/api/student/register", methods=["POST"])
def student_register():

    data = request.get_json(silent=True) or {}

    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    course = str(data.get("course", "")).strip()
    branch = str(data.get("branch", "")).strip()
    study_year = str(data.get("study_year", "")).strip()

    if not all([
        name, email, password, course, branch, study_year
    ]):
        return jsonify({
            "message": "Please fill in all registration fields."
        }), 400

    if len(password) < 8:
        return jsonify({
            "message": "Password must contain at least 8 characters."
        }), 400

    if User.query.filter_by(email=email).first():
        return jsonify({
            "message": "This email is already registered."
        }), 409

    student = User(
        name=name,
        email=email,
        password=generate_password_hash(password),
        role="student",
        course=course,
        branch=branch,
        study_year=study_year
    )

    try:
        db.session.add(student)
        db.session.commit()

        return jsonify({
            "message": "Student registration successful!",
            "student": {
                "id": student.id,
                "name": student.name,
                "email": student.email,
                "course": student.course,
                "branch": student.branch,
                "study_year": student.study_year
            }
        }), 201

    except Exception:
        db.session.rollback()
        app.logger.exception("Student registration failed")

        return jsonify({
            "message": "Registration failed. Please try again."
        }), 500


# ==================================================
# 6. STUDENT LOGIN
# ==================================================

@app.route("/api/student/login", methods=["POST"])
def student_login():

    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    student = User.query.filter_by(
        email=email,
        role="student"
    ).first()

    if not student or not check_password_hash(
        student.password, password
    ):
        return jsonify({
            "message": "Invalid student email or password."
        }), 401

    session.clear()
    session["user_id"] = student.id
    session["role"] = "student"

    return jsonify({
        "message": "Student login successful!",
        "user": {
            "id": student.id,
            "name": student.name,
            "email": student.email,
            "role": student.role,
            "course": student.course,
            "branch": student.branch,
            "study_year": student.study_year
        }
    }), 200


# ==================================================
# 7. ADMIN LOGIN
# ==================================================

@app.route("/api/admin/login", methods=["POST"])
def admin_login():

    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    admin = User.query.filter_by(
        email=email,
        role="admin"
    ).first()

    if not admin or not check_password_hash(
        admin.password, password
    ):
        return jsonify({
            "message": "Invalid admin email or password."
        }), 401

    session.clear()
    session["user_id"] = admin.id
    session["role"] = "admin"

    return jsonify({
        "message": "Admin login successful!",
        "user": {
            "id": admin.id,
            "name": admin.name,
            "email": admin.email,
            "role": admin.role
        }
    }), 200


# ==================================================
# 8. CURRENT LOGGED-IN USER
# ==================================================

@app.route("/api/me", methods=["GET"])
@login_required()
def current_user():

    user = db.session.get(User, session["user_id"])

    if not user:
        session.clear()

        return jsonify({
            "message": "User not found."
        }), 404

    return jsonify({
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "course": user.course,
            "branch": user.branch,
            "study_year": user.study_year
        }
    }), 200


# ==================================================
# 9. STUDENT PROFILE UPDATE
# ==================================================

@app.route("/api/student/profile", methods=["PUT"])
@login_required(role="student")
def update_student_profile():

    student = db.session.get(User, session["user_id"])

    if not student:
        return jsonify({
            "message": "Student not found."
        }), 404

    data = request.get_json(silent=True) or {}

    student.name = str(
        data.get("name", student.name)
    ).strip()

    student.course = str(
        data.get("course", student.course or "")
    ).strip()

    student.branch = str(
        data.get("branch", student.branch or "")
    ).strip()

    student.study_year = str(
        data.get("study_year", student.study_year or "")
    ).strip()

    if not all([
        student.name,
        student.course,
        student.branch,
        student.study_year
    ]):
        return jsonify({
            "message": "Please provide all profile details."
        }), 400

    try:
        db.session.commit()

        return jsonify({
            "message": "Profile updated successfully."
        }), 200

    except Exception:
        db.session.rollback()
        app.logger.exception("Profile update failed")

        return jsonify({
            "message": "Could not update profile."
        }), 500


# ==================================================
# 10. LOGOUT
# ==================================================

@app.route("/api/logout", methods=["POST"])
def logout():

    session.clear()

    return jsonify({
        "message": "Logged out successfully."
    }), 200


# ==================================================
# 11. SUBMIT COMPLAINT WITH NLP AND GROUPING
# ==================================================

@app.route("/api/complaints", methods=["POST"])
@login_required(role="student")
def submit_complaint():

    data = request.get_json(silent=True) or {}

    title = str(data.get("title", "")).strip()
    description = str(data.get("description", "")).strip()
    location = str(data.get("location", "")).strip()

    if not title or not description:
        return jsonify({
            "message": "Complaint title and description are required."
        }), 400

    try:
        # NLP-based category prediction
        category, department = classify_complaint(
            title,
            description
        )

        # NLP-based extractive summary
        summary = generate_summary(description)

        # Find an existing similar complaint
        matching_id = find_matching_complaint(
            title,
            description,
            category,
            location
        )

        complaint = Complaint(
            student_id=session["user_id"],
            title=title,
            description=description,
            location=location,
            category=category,
            department=department,
            ai_summary=summary,
            status="Pending",
            common_issue_id=matching_id
        )

        db.session.add(complaint)
        db.session.commit()

        root_id = matching_id or complaint.id

        return jsonify({
            "message": "Complaint submitted successfully!",
            "complaint": {
                "id": complaint.id,
                "title": complaint.title,
                "category": complaint.category,
                "department": complaint.department,
                "ai_summary": complaint.ai_summary,
                "status": complaint.status,
                "common_issue_id": root_id,
                "is_grouped": matching_id is not None,
                "affected_students": get_group_student_count(root_id)
            }
        }), 201

    except Exception:
        db.session.rollback()
        app.logger.exception("Complaint submission failed")

        return jsonify({
            "message": "Could not submit complaint."
        }), 500


# ==================================================
# 12. STUDENT COMPLAINT HISTORY
# ==================================================

@app.route("/api/student/complaints", methods=["GET"])
@login_required(role="student")
def student_complaints():

    complaints = Complaint.query.filter_by(
        student_id=session["user_id"]
    ).order_by(
        Complaint.created_at.desc()
    ).all()

    result = []

    for complaint in complaints:

        root = get_root_complaint(complaint)

        result.append({
            "id": complaint.id,
            "title": complaint.title,
            "description": complaint.description,
            "location": complaint.location,
            "category": complaint.category,
            "department": complaint.department,
            "ai_summary": complaint.ai_summary,
            "status": complaint.status,
            "common_issue_id": root.id,
            "support_count": get_group_support_count(root.id),
            "affected_students": get_group_student_count(root.id),
            "created_at": complaint.created_at.isoformat()
        })

    return jsonify({
        "complaints": result
    }), 200


# ==================================================
# 13. COMMON ISSUES - GROUPED VIEW
# ==================================================

@app.route("/api/common-issues", methods=["GET"])
@login_required(role="student")
def common_issues():

    # Get only root complaints.
    complaints = Complaint.query.filter_by(
        common_issue_id=None
    ).order_by(
        Complaint.created_at.desc()
    ).all()

    result = []

    for complaint in complaints:

        # Get the root complaint and its grouped reports.
        group_complaints = get_group_complaints(complaint.id)

        # Count distinct students who actually submitted reports.
        reporter_ids = {
            item.student_id
            for item in group_complaints
        }

        # Show only issues reported by at least 2 different students.
        if len(reporter_ids) < 2:
            continue

        result.append({
            "id": complaint.id,
            "title": complaint.title,
            "description": complaint.description,
            "location": complaint.location,
            "category": complaint.category,
            "department": complaint.department,
            "ai_summary": complaint.ai_summary,
            "status": complaint.status,
            "support_count": get_group_support_count(complaint.id),
            "affected_students": get_group_student_count(complaint.id),
            "report_count": len(group_complaints)
        })

    return jsonify({
        "common_issues": result
    }), 200


# ==================================================
# 14. SUPPORT A COMMON COMPLAINT
# ==================================================

@app.route(
    "/api/complaints/<int:complaint_id>/support",
    methods=["POST"]
)
@login_required(role="student")
def support_complaint(complaint_id):

    complaint = db.session.get(
        Complaint,
        complaint_id
    )

    if not complaint:
        return jsonify({
            "message": "Complaint not found."
        }), 404

    root = get_root_complaint(complaint)
    student_id = session["user_id"]

    group_complaints = get_group_complaints(root.id)

    group_ids = [
        item.id
        for item in group_complaints
    ]

    # A student who already reported this issue cannot support it again.
    already_reported = any(
        item.student_id == student_id
        for item in group_complaints
    )

    already_supported = ComplaintSupport.query.filter(
        ComplaintSupport.complaint_id.in_(group_ids),
        ComplaintSupport.student_id == student_id
    ).first()

    if already_reported or already_supported:
        return jsonify({
            "message": "You have already reported or supported this issue."
        }), 409

    support = ComplaintSupport(
        complaint_id=root.id,
        student_id=student_id
    )

    try:
        db.session.add(support)
        db.session.commit()

        return jsonify({
            "message": "Your support has been recorded.",
            "support_count": get_group_support_count(root.id),
            "affected_students": get_group_student_count(root.id)
        }), 201

    except Exception:
        db.session.rollback()
        app.logger.exception("Complaint support failed")

        return jsonify({
            "message": "Could not record your support."
        }), 500


# ==================================================
# 15. ADMIN DASHBOARD
# ==================================================

@app.route("/api/admin/dashboard", methods=["GET"])
@login_required(role="admin")
def admin_dashboard():

    total = Complaint.query.count()

    pending = Complaint.query.filter_by(
        status="Pending"
    ).count()

    in_progress = Complaint.query.filter_by(
        status="In Progress"
    ).count()

    resolved = Complaint.query.filter_by(
        status="Resolved"
    ).count()

    complaints = Complaint.query.order_by(
        Complaint.created_at.desc()
    ).all()

    result = []

    for complaint in complaints:

        student = db.session.get(
            User,
            complaint.student_id
        )

        root = get_root_complaint(complaint)

        result.append({
            "id": complaint.id,
            "student_name": student.name if student else "Unknown",
            "title": complaint.title,
            "description": complaint.description,
            "location": complaint.location,
            "category": complaint.category,
            "department": complaint.department,
            "ai_summary": complaint.ai_summary,
            "status": complaint.status,
            "common_issue_id": root.id,
            "is_grouped": complaint.common_issue_id is not None,
            "support_count": get_group_support_count(root.id),
            "affected_students": get_group_student_count(root.id),
            "created_at": complaint.created_at.isoformat()
        })

    common_issue_count = Complaint.query.filter_by(
        common_issue_id=None
    ).count()

    return jsonify({
        "statistics": {
            "total": total,
            "pending": pending,
            "in_progress": in_progress,
            "resolved": resolved,
            "common_issues": common_issue_count
        },
        "complaints": result
    }), 200


# ==================================================
# 16. ADMIN UPDATE COMPLAINT
# ==================================================

@app.route(
    "/api/admin/complaints/<int:complaint_id>",
    methods=["PUT"]
)
@login_required(role="admin")
def admin_update_complaint(complaint_id):

    complaint = db.session.get(
        Complaint,
        complaint_id
    )

    if not complaint:
        return jsonify({
            "message": "Complaint not found."
        }), 404

    data = request.get_json(silent=True) or {}

    allowed_statuses = [
        "Pending",
        "In Progress",
        "Resolved"
    ]

    status = data.get("status")

    if status is not None and status not in allowed_statuses:
        return jsonify({
            "message": "Invalid complaint status."
        }), 400

    if status:
        complaint.status = status

    if "department" in data:
        department = str(data["department"]).strip()

        if not department:
            return jsonify({
                "message": "Department cannot be empty."
            }), 400

        complaint.department = department

    try:
        db.session.commit()

        return jsonify({
            "message": "Complaint updated successfully."
        }), 200

    except Exception:
        db.session.rollback()
        app.logger.exception("Admin complaint update failed")

        return jsonify({
            "message": "Could not update complaint."
        }), 500


# ==================================================
# 17. DATABASE INITIALIZATION
# ==================================================

with app.app_context():
    db.create_all()


# ==================================================
# 18. RUN FLASK SERVER
# ==================================================

if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )
