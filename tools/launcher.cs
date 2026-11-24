using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

class LocalNoteLauncher
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    static string baseDir;

    static void Main()
    {
        baseDir = AppDomain.CurrentDomain.BaseDirectory;
        if (baseDir.EndsWith("\\")) baseDir = baseDir.Substring(0, baseDir.Length - 1);

        string serverJs = Path.Combine(baseDir, "server.js");
        if (!File.Exists(serverJs)) { Fail("server.js not found: " + serverJs); return; }

        string node = FindNode();
        if (node == null)
        {
            Fail("node.exe not found.\r\n\r\nPut node.exe next to this file (portable), or install Node.js 18+ from https://nodejs.org, then run this again.");
            return;
        }

        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(node, "\"" + serverJs + "\"");
            psi.WorkingDirectory = baseDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            Process p = Process.Start(psi);
            Log("started pid=" + p.Id + " node=" + node);
        }
        catch (Exception ex)
        {
            Fail("failed to start node: " + ex.Message);
        }
    }

    static string FindNode()
    {
        // 1) 便携优先：程序目录自带的 node.exe
        string own = Path.Combine(baseDir, "node.exe");
        if (File.Exists(own)) return own;

        string path = Environment.GetEnvironmentVariable("PATH");
        if (path != null)
        {
            string[] parts = path.Split(';');
            foreach (string raw in parts)
            {
                string dir = raw.Trim().Trim('"');
                if (dir.Length == 0) continue;
                string cand = Path.Combine(dir, "node.exe");
                if (File.Exists(cand)) return cand;
            }
        }

        string pf = Environment.GetEnvironmentVariable("ProgramFiles");
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
        string lad = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        string nvmHome = Environment.GetEnvironmentVariable("NVM_HOME");
        string nvmSym = Environment.GetEnvironmentVariable("NVM_SYMLINK");

        string[] fixedPaths = new string[]
        {
            pf  == null ? null : Path.Combine(pf, "nodejs\\node.exe"),
            pf86 == null ? null : Path.Combine(pf86, "nodejs\\node.exe"),
            lad == null ? null : Path.Combine(lad, "Programs\\nodejs\\node.exe"),
            nvmHome == null ? null : Path.Combine(nvmHome, "node.exe"),
            nvmSym == null ? null : Path.Combine(nvmSym, "node.exe"),
            "C:\\nvm4w\\nodejs\\node.exe",
            "C:\\Program Files\\nodejs\\node.exe",
            "C:\\Program Files (x86)\\nodejs\\node.exe"
        };
        foreach (string p in fixedPaths)
        {
            if (p != null && File.Exists(p)) return p;
        }

        string[] keys = new string[]
        {
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\node.exe",
            "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\node.exe"
        };
        foreach (string key in keys)
        {
            string v = ReadAppPath(Registry.LocalMachine, key);
            if (v != null && File.Exists(v)) return v;
            v = ReadAppPath(Registry.CurrentUser, key);
            if (v != null && File.Exists(v)) return v;
        }

        string up = Environment.GetEnvironmentVariable("USERPROFILE");
        if (up != null)
        {
            string root = Path.Combine(up, ".workbuddy\\binaries\\node\\versions");
            if (Directory.Exists(root))
            {
                DirectoryInfo[] dirs = new DirectoryInfo(root).GetDirectories();
                string best = null;
                DateTime bestTime = DateTime.MinValue;
                foreach (DirectoryInfo d in dirs)
                {
                    string cand = Path.Combine(d.FullName, "node.exe");
                    if (File.Exists(cand) && d.LastWriteTime > bestTime)
                    {
                        best = cand;
                        bestTime = d.LastWriteTime;
                    }
                }
                if (best != null) return best;
            }
        }

        return null;
    }

    static string ReadAppPath(RegistryKey root, string key)
    {
        try
        {
            RegistryKey k = root.OpenSubKey(key);
            if (k == null) return null;
            object o = k.GetValue("");
            k.Close();
            if (o == null) return null;
            return ((string)o).Trim().Trim('"');
        }
        catch { return null; }
    }

    static void Fail(string msg)
    {
        Log("ERROR " + msg);
        try { MessageBoxW(IntPtr.Zero, msg, "LocalNote", 0x10); } catch { }
    }

    static void Log(string msg)
    {
        try
        {
            string logsDir = Path.Combine(baseDir, "logs");
            if (!Directory.Exists(logsDir)) Directory.CreateDirectory(logsDir);
            string f = Path.Combine(logsDir, "boot.log");
            FileInfo fi = new FileInfo(f);
            if (fi.Exists && fi.Length > 1048576) File.Delete(f);
            using (StreamWriter w = new StreamWriter(f, true, new UTF8Encoding(false)))
            {
                w.WriteLine(DateTime.Now.ToString("yyyy/MM/dd HH:mm:ss") + "  " + msg);
            }
        }
        catch { }
    }
}