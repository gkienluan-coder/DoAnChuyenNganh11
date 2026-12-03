
from pathlib import Path

import chromadb
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer


# Duong dan thu muc
BASE_DIR = Path(__file__).parent
DOCS_DIR = BASE_DIR / "documents"
DB_DIR = BASE_DIR / "vectorstore"

# Mo hinh embedding ho tro tieng Viet
MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


def read_documents():
    documents = []

    if not DOCS_DIR.exists():
        print(f"Khong tim thay thu muc: {DOCS_DIR}")
        return documents

    for path in DOCS_DIR.iterdir():
        if not path.is_file():
            continue

        if path.suffix.lower() == ".txt":
            text = path.read_text(encoding="utf-8")
            documents.append((path.name, text))

        elif path.suffix.lower() == ".pdf":
            reader = PdfReader(str(path))
            text = "\n".join(
                page.extract_text() or ""
                for page in reader.pages
            )
            documents.append((path.name, text))

    return documents


def split_text(text, chunk_size=700, overlap=100):
    chunks = []
    start = 0
    step = chunk_size - overlap

    while start < len(text):
        chunk = text[start:start + chunk_size].strip()

        if chunk:
            chunks.append(chunk)

        start += step

    return chunks


def main():
    files = read_documents()

    if not files:
        print("Chua co file TXT hoac PDF trong rag/documents/")
        return

    print("Dang tai mo hinh embedding...")
    model = SentenceTransformer(MODEL_NAME)

    DB_DIR.mkdir(parents=True, exist_ok=True)

    client = chromadb.PersistentClient(
        path=str(DB_DIR)
    )

    collection_name = "finance_knowledge"

    # Xoa collection cu de nap lai tai lieu
    try:
        client.delete_collection(collection_name)
    except Exception:
        pass

    collection = client.create_collection(
        name=collection_name
    )

    ids = []
    texts = []
    metadatas = []

    for filename, text in files:
        chunks = split_text(text)

        for index, chunk in enumerate(chunks):
            ids.append(f"{filename}_{index}")
            texts.append(chunk)
            metadatas.append({
                "source": filename,
                "chunk": index
            })

    if not texts:
        print("Tai lieu khong co noi dung de xu ly.")
        return

    print(f"Dang tao embedding cho {len(texts)} doan...")

    embeddings = model.encode(
        texts,
        normalize_embeddings=True
    ).tolist()

    collection.add(
        ids=ids,
        documents=texts,
        embeddings=embeddings,
        metadatas=metadatas
    )

    print("Nap tai lieu thanh cong!")
    print(f"So file: {len(files)}")
    print(f"So doan da nap: {len(texts)}")
    print(f"Vi tri vector database: {DB_DIR}")


if __name__ == "__main__":
    main()