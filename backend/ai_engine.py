
import re

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics.pairwise import cosine_similarity


# --------------------------------------------------
# 1. NLP TRAINING DATA
# --------------------------------------------------

TRAINING_DATA = [

    # Academic
    ("classes are not conducted regularly", "Academic"),
    ("lecturer is not taking classes", "Academic"),
    ("syllabus is not completed", "Academic"),
    ("faculty is absent from class", "Academic"),
    ("need extra classes for students", "Academic"),
    ("classroom teaching schedule problem", "Academic"),
    ("teacher is not explaining lessons", "Academic"),
    ("academic timetable problem", "Academic"),

    # Infrastructure
    ("wifi connection is very slow", "Infrastructure"),
    ("internet is not working in campus", "Infrastructure"),
    ("wifi connectivity problem in college", "Infrastructure"),
    ("unable to connect to college wifi", "Infrastructure"),
    ("water leakage in classroom ceiling", "Infrastructure"),
    ("classroom fans are not working", "Infrastructure"),
    ("fans are not working in classroom", "Infrastructure"),
    ("projector and computer are damaged", "Infrastructure"),
    ("electricity problem in laboratory", "Infrastructure"),
    ("broken desks and chairs", "Infrastructure"),
    ("classroom building maintenance problem", "Infrastructure"),
    ("lights are not working in classroom", "Infrastructure"),
    ("computer lab equipment is damaged", "Infrastructure"),

    # Administration
    ("bonafide certificate is delayed", "Administration"),
    ("student id card has not been issued", "Administration"),
    ("administrative office is not responding", "Administration"),
    ("document verification is delayed", "Administration"),
    ("fee receipt is not provided", "Administration"),
    ("admission process problem", "Administration"),

    # Transportation
    ("college bus is arriving late", "Transportation"),
    ("college bus delay every morning", "Transportation"),
    ("bus route is not available", "Transportation"),
    ("college bus is overcrowded", "Transportation"),
    ("driver is not following the schedule", "Transportation"),
    ("transport facility problem", "Transportation"),
    ("students are missing lectures because bus is late", "Transportation"),
    ("college bus is not coming on time", "Transportation"),
    ("bus transportation complaint", "Transportation"),

    # Hostel
    ("hostel drinking water is not clean", "Hostel"),
    ("hostel food quality is poor", "Hostel"),
    ("hostel bathroom is not clean", "Hostel"),
    ("hostel room maintenance problem", "Hostel"),
    ("hostel wifi is not working", "Hostel"),
    ("hostel electricity problem", "Hostel"),

    # Examination
    ("internal marks are not updated", "Examination"),
    ("exam timetable has not been announced", "Examination"),
    ("hall ticket is not available", "Examination"),
    ("exam result is incorrect", "Examination"),
    ("difficulty in examination registration", "Examination"),
    ("exam fee payment problem", "Examination"),

    # Other
    ("suggestion about college activities", "Other"),
    ("general student concern", "Other"),
    ("request for a new student facility", "Other"),
    ("suggestion for improving college facilities", "Other"),
]

TRAINING_TEXTS = [item[0] for item in TRAINING_DATA]
TRAINING_LABELS = [item[1] for item in TRAINING_DATA]


# --------------------------------------------------
# 2. TRAIN MACHINE LEARNING MODEL
# --------------------------------------------------

classifier_vectorizer = TfidfVectorizer(
    ngram_range=(1, 2),
    stop_words="english",
    sublinear_tf=True
)

X_train = classifier_vectorizer.fit_transform(TRAINING_TEXTS)

classifier_model = LogisticRegression(
    max_iter=1000,
    class_weight="balanced",
    random_state=42
)

classifier_model.fit(X_train, TRAINING_LABELS)


# --------------------------------------------------
# 3. DEPARTMENT MAPPING
# --------------------------------------------------

DEPARTMENTS = {
    "Academic": "Academic Department",
    "Infrastructure": "Maintenance Department",
    "Administration": "Administrative Office",
    "Transportation": "Transport Department",
    "Hostel": "Hostel Administration",
    "Examination": "Examination Department",
    "Other": "Student Affairs",
}


# --------------------------------------------------
# 4. KEYWORD-BASED NLP CLASSIFICATION
# --------------------------------------------------

def rule_based_classification(text):

    text = text.lower()

    # Hostel-specific complaints
    if re.search(r"\b(hostel|dormitory)\b", text):
        return "Hostel"

    # Transportation complaints
    if re.search(
        r"\b(bus|transport|transportation|driver|bus route)\b",
        text
    ):
        return "Transportation"

    # Wi-Fi and internet complaints
    if re.search(
        r"\b(wifi|wi-fi|internet|network connectivity)\b",
        text
    ):
        return "Infrastructure"

    # Infrastructure complaints
    if re.search(
        r"\b(fan|fans|electricity|water leakage|"
        r"projector|computer|desk|desks|chair|chairs|"
        r"light|lights|building maintenance|classroom)\b",
        text
    ):
        return "Infrastructure"

    # Examination complaints
    if re.search(
        r"\b(exam|examination|hall ticket|internal marks|"
        r"exam result|exam timetable)\b",
        text
    ):
        return "Examination"

    # Administration complaints
    if re.search(
        r"\b(bonafide|id card|fee receipt|"
        r"document verification|administrative office|admission)\b",
        text
    ):
        return "Administration"

    # Academic complaints
    if re.search(
        r"\b(lecturer|faculty|syllabus|teaching|"
        r"classes|class schedule|academic timetable)\b",
        text
    ):
        return "Academic"

    return None


# --------------------------------------------------
# 5. NLP + MACHINE LEARNING CLASSIFICATION
# --------------------------------------------------

def classify_complaint(title, description):

    complaint_text = f"{title} {description}".strip()

    if not complaint_text:
        return "Other", DEPARTMENTS["Other"]

    # First use clear complaint keywords
    predicted_category = rule_based_classification(
        complaint_text
    )

    # If no clear keyword matches, use ML
    if predicted_category is None:

        complaint_vector = classifier_vectorizer.transform(
            [complaint_text]
        )

        predicted_category = classifier_model.predict(
            complaint_vector
        )[0]

    department = DEPARTMENTS.get(
        predicted_category,
        DEPARTMENTS["Other"]
    )

    return predicted_category, department


# --------------------------------------------------
# 6. NLP-BASED EXTRACTIVE SUMMARY GENERATION
# --------------------------------------------------

def generate_summary(description, max_sentences=2):

    if not description or not description.strip():
        return "No complaint description provided."

    sentences = re.split(
        r"(?<=[.!?])\s+",
        description.strip()
    )

    sentences = [
        sentence.strip()
        for sentence in sentences
        if len(sentence.strip().split()) >= 3
    ]

    if not sentences:
        return description.strip()

    if len(sentences) <= max_sentences:
        return " ".join(sentences)

    try:

        vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2)
        )

        sentence_vectors = vectorizer.fit_transform(
            sentences
        )

        similarity_matrix = cosine_similarity(
            sentence_vectors
        )

        scores = similarity_matrix.sum(axis=1)

        ranked_indices = sorted(
            range(len(sentences)),
            key=lambda index: scores[index],
            reverse=True
        )

        selected_indices = sorted(
            ranked_indices[:max_sentences]
        )

        summary = " ".join(
            sentences[index]
            for index in selected_indices
        )

        return summary

    except ValueError:

        return " ".join(
            sentences[:max_sentences]
        )