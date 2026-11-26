
from getpass import getpass

from app import app
from extensions import db
from models import User
from werkzeug.security import generate_password_hash


with app.app_context():

    print("Create Campus Admin Account")

    name = input("Admin name: ").strip()
    email = input("Admin email: ").strip().lower()
    password = getpass("Admin password (minimum 8 characters): ")

    if not name or not email or len(password) < 8:
        print("Enter valid details. Password must have at least 8 characters.")

    elif User.query.filter_by(email=email).first():
        print("This email already exists.")

    else:
        admin = User(
            name=name,
            email=email,
            password=generate_password_hash(password),
            role="admin"
        )

        db.session.add(admin)
        db.session.commit()

        print("Admin account created successfully!")
