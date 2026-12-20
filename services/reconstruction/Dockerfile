FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && mkdir /data && chown 1000:1000 /data
COPY worker.py ./
USER 1000:1000
ENV STRIDE_DATA=/data
CMD ["python","-u","worker.py"]
