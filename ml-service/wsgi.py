from app import app

# gunicorn entrypoint: gunicorn wsgi:app
if __name__ == "__main__":
    app.run()
