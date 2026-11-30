from getpass import getpass
from app import app
from extensions import db
from models import User
from werkzeug.security import generate_password_hash

with app.app_context():

    print("\n===== CAMPUSCONNECT ADMIN SETUP =====")

    name = input("Admin name: ").strip()
    email = input("Admin email: ").strip().lower()
    password = getpass("New admin password: ")

    if not name or not email or len(password) < 8:
        print("Invalid details. Password must contain at least 8 characters.")

    else:
        admin = User.query.filter_by(email=email).first()

        if admin:
            confirm = input(
                "This email already exists. Make this account an admin? (yes/no): "
            ).strip().lower()

            if confirm != "yes":
                print("Operation cancelled.")
            else:
                admin.name = name
                admin.password = generate_password_hash(password)
                admin.role = "admin"

                db.session.commit()
                print("Admin account updated successfully!")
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
